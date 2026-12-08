"""One run: a task executed with a harness in an isolated workspace, with quota, tokens and time measured."""
import json
import shutil
import subprocess
import time
from collections import Counter

import quota
from common import (HARNESSES, RUNS, TASKS, WORKSPACES, config, log, now, read_json,
                    run_claude, set_state, write_json)


def harness_dir(version):
    matches = sorted(HARNESSES.glob(f"{version}*"))
    if not matches:
        raise SystemExit(f"Harness {version} not found")
    return matches[0]


def run_dir(version, task, rep):
    return RUNS / version / task / f"r{rep}"


def workspace(version, task, rep):
    return WORKSPACES / f"{version}__{task}__r{rep}"


def expected_pct(stage):
    """Largest 5h-quota % a step of this kind has used so far (a prudent default before the first one)."""
    defaults = {"run": 40, "judge": 15, "optimize": 15}
    pattern = {"run": "v*/*/r*/metrics.json", "judge": "v*/*/r*/judge.json", "optimize": "_optimizer/*.json"}[stage]
    seen = []
    for f in RUNS.glob(pattern):
        d = read_json(f) or {}
        q = d.get("quota_pct") if stage == "run" else d.get("overhead_quota_pct")
        if (q or {}).get("five_hour") is not None:
            seen.append(q["five_hour"])
    return max(seen) if seen else defaults[stage]


def wait_for_quota(stage):
    """Start a step only if it fits in the current 5-hour window; otherwise wait for the reset."""
    ceiling = config()["five_hour_ceiling_pct"]
    need = expected_pct(stage)
    while True:
        q = quota.read(fresh=True)
        pct = ((q or {}).get("five_hour") or {}).get("pct")
        if pct is None or pct + need <= ceiling:
            return q
        wait = quota.seconds_until_reset(q) + 60
        set_state(phase="waiting_quota", detail=f"{stage}: 5h at {pct}% + ~{need}% doesn't fit; {int(wait / 60)} min")
        log(f"{stage}: 5h at {pct}% + ~{need}% > {ceiling}%: waiting {int(wait / 60)} min for the reset")
        time.sleep(min(wait, 900))


def hit_limit(res):
    """True if Claude stopped because the subscription limit was reached (the run is then invalid)."""
    text = f"{res.get('terminal_reason')} {res.get('result')} {res.get('api_error_status')}".lower()
    return bool(res.get("is_error")) and any(k in text for k in ("rate_limit", "rate limit", "usage limit", "limit reached", "429"))


def docker_down(ws):
    if any((ws / f).exists() for f in ("docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml")):
        subprocess.run(["docker", "compose", "down", "-v", "--remove-orphans", "--rmi", "local"],
                       cwd=ws, capture_output=True, timeout=600)


def prepare_workspace(version, task, rep):
    ws = workspace(version, task, rep)
    if ws.exists():
        docker_down(ws)
        shutil.rmtree(ws)
    ws.mkdir(parents=True)
    spec = read_json(TASKS / task / "task.json")
    if spec.get("fixture"):
        shutil.copytree(TASKS / task / spec["fixture"], ws, dirs_exist_ok=True)
    shutil.copytree(harness_dir(version) / "overlay", ws, dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns(".gitkeep"))
    git = ["git", "-c", "user.name=hx", "-c", "user.email=hx@localhost"]
    subprocess.run(["git", "init", "-q"], cwd=ws, check=True)
    subprocess.run(git + ["add", "-A"], cwd=ws, check=True)
    subprocess.run(git + ["commit", "-q", "--allow-empty", "-m", "initial state"], cwd=ws, check=True)
    return ws


def digest(transcript):
    """Compact, deterministic summary of a transcript: what the optimizer reads instead of the raw log."""
    tools, subagents, models, result_chars, images = Counter(), Counter(), Counter(), Counter(), Counter()
    seen, peak_context, init, names = set(), 0, {}, {}
    for line in transcript.read_text(errors="replace").splitlines():
        try:
            m = json.loads(line)
        except json.JSONDecodeError:
            continue
        if m.get("type") == "system" and m.get("subtype") == "init":
            init = {k: m.get(k) for k in ("claude_code_version", "model", "permissionMode")}
            init["agents"], init["skills"] = m.get("agents"), m.get("skills")
        scope = "subagent" if m.get("parent_tool_use_id") else "main"
        if m.get("type") == "user":  # tool results: how much text each tool pours into the context
            for block in (m.get("message") or {}).get("content") or []:
                if isinstance(block, dict) and block.get("type") == "tool_result":
                    tool = f"{scope}:{names.get(block.get('tool_use_id'), '?')}"
                    content = block.get("content")
                    parts = content if isinstance(content, list) else [content]
                    for part in parts:
                        if isinstance(part, dict) and part.get("type") == "image":
                            images[tool] += 1  # base64 size says nothing about tokens: count images instead
                        else:
                            result_chars[tool] += len(json.dumps(part, ensure_ascii=False))
            continue
        if m.get("type") != "assistant":
            continue
        msg = m.get("message", {})
        for block in msg.get("content", []):
            if block.get("type") == "tool_use":
                names[block.get("id")] = block["name"]
                tools[f"{scope}:{block['name']}"] += 1
                if block["name"] in ("Task", "Agent"):
                    subagents[block.get("input", {}).get("subagent_type", "general-purpose")] += 1
        if msg.get("id") in seen:
            continue
        seen.add(msg.get("id"))
        models[f"{scope}:{msg.get('model')}"] += 1
        u = msg.get("usage") or {}
        if scope == "main":
            ctx = u.get("input_tokens", 0) + u.get("cache_read_input_tokens", 0) + u.get("cache_creation_input_tokens", 0)
            peak_context = max(peak_context, ctx)
    return {"init": init, "tool_calls": dict(tools.most_common()), "subagents": dict(subagents),
            "api_calls_by_model": dict(models), "peak_main_context_tokens": peak_context,
            "tool_result_chars": dict(result_chars.most_common()), "images_read": dict(images)}


def execute(version, task, rep, retry_on_limit=True):
    """Run the task with the harness and record metrics (not quality: that is the judge's step)."""
    rd = run_dir(version, task, rep)
    spec = read_json(TASKS / task / "task.json")
    h = read_json(harness_dir(version) / "harness.json")
    prompt = (TASKS / task / "prompt.md").read_text()

    for attempt in range(1, 4):
        ws = prepare_workspace(version, task, rep)
        before = wait_for_quota("run")
        set_state(phase="running", version=version, task=task, rep=rep, started_at=now(), detail=f"attempt {attempt}")
        log(f"run {version}/{task}/r{rep}: start (attempt {attempt})")
        res = run_claude(prompt, ws, rd / "transcript.jsonl", model=h.get("model"), effort=h.get("effort"),
                         extra_args=h.get("extra_args", []), timeout_s=spec["timeout_min"] * 60,
                         on_tick=lambda s: set_state(elapsed_s=int(s)))
        after = quota.read(fresh=True)
        docker_down(ws)
        if not hit_limit(res) or not retry_on_limit:
            break
        # Cut off by the subscription limit: the measurement is worthless, so wait for the reset and start over.
        log(f"run {version}/{task}/r{rep}: hit the usage limit, discarding and retrying after the reset")
        time.sleep(quota.seconds_until_reset(after) + 60)

    usage = res.get("usage") or {}
    metrics = {
        "version": version, "task": task, "rep": rep, "finished_at": now(),
        "quota_pct": quota.delta(before, after),
        "quota_before": before, "quota_after": after,
        "cost_usd_equiv": res.get("total_cost_usd"),
        "tokens": {k: usage.get(k, 0) for k in
                   ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")},
        "model_usage": res.get("modelUsage"),
        "subagent_stats": res.get("subagent_stats"),
        "duration_s": round((res.get("duration_ms") or 0) / 1000, 1) or res["_wall_s"],
        "num_turns": res.get("num_turns"),
        "is_error": res.get("is_error"), "terminal_reason": res.get("terminal_reason"),
        "timed_out": res["_timed_out"], "exit_code": res["_exit_code"], "attempts": attempt,
        "hit_limit": hit_limit(res),
        "final_message": (res.get("result") or "")[-2000:],
        "workspace": str(ws),
    }
    write_json(rd / "metrics.json", metrics)
    write_json(rd / "digest.json", digest(rd / "transcript.jsonl"))
    log(f"run {version}/{task}/r{rep}: done in {metrics['duration_s']}s, "
        f"5h quota +{metrics['quota_pct']['five_hour']}%, ${metrics['cost_usd_equiv']}")
    return metrics
