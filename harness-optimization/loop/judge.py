"""Judge step: a separate Claude session, blind to the harness, gives a GO / NO GO on the delivered project."""
import json
import re
import shutil

import quota
from common import PROMPTS, TASKS, WORKSPACES, config, log, read_json, run_claude, set_state, write_json
from run import docker_down, run_dir, wait_for_quota, workspace

SCHEMA = {
    "type": "object",
    "required": ["go", "summary", "blocking_issues"],
    "properties": {
        "go": {"type": "boolean"},
        "summary": {"type": "string"},
        "blocking_issues": {"type": "array", "items": {"type": "string"}},
        "minor_issues": {"type": "array", "items": {"type": "string"}},
    },
}


def _parse(res):
    if isinstance(res.get("structured_output"), dict):
        return res["structured_output"]
    text = res.get("result") or ""
    match = re.search(r"\{.*\}", text, re.S)
    if match:
        try:
            return json.loads(match.group(0))
        except json.JSONDecodeError:
            pass
    return None


def judge(version, task, rep):
    cfg = config()
    rd, ws = run_dir(version, task, rep), workspace(version, task, rep)
    # The judge runs from an empty folder so it never loads the harness's CLAUDE.md or settings.
    cwd = WORKSPACES.parent / "judge" / f"{version}__{task}__r{rep}"
    shutil.rmtree(cwd, ignore_errors=True)
    cwd.mkdir(parents=True)
    prompt = (PROMPTS / "judge.md").read_text().format(
        project=ws, shots=cwd / "shots",
        task=(TASKS / task / "prompt.md").read_text(),
        criteria=(TASKS / task / "criteria.md").read_text())

    before = wait_for_quota("judge")
    set_state(phase="judging", version=version, task=task, rep=rep, detail="")
    log(f"judge {version}/{task}/r{rep}: start")
    res = run_claude(prompt, cwd, rd / "judge_transcript.jsonl", model=cfg["judge"]["model"],
                     effort=cfg["judge"]["effort"], timeout_s=cfg["judge"]["timeout_min"] * 60,
                     extra_args=["--add-dir", str(ws), "--json-schema", json.dumps(SCHEMA)],
                     on_tick=lambda s: set_state(elapsed_s=int(s)))
    docker_down(ws)
    verdict = _parse(res) or {"go": None, "summary": "judge failed", "blocking_issues": []}
    verdict["overhead_quota_pct"] = quota.delta(before, quota.read(fresh=True))
    write_json(rd / "judge.json", verdict)
    log(f"judge {version}/{task}/r{rep}: {'GO' if verdict['go'] else 'NO GO' if verdict['go'] is False else 'FAILED'}")
    return verdict


if __name__ == "__main__":
    import sys
    judge(sys.argv[1], sys.argv[2], int(sys.argv[3]))
