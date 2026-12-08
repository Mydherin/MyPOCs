"""Entry point. The improvement loop advances one step at a time; the user launches each step.

  python3 loop/loop.py ui                          panel on http://localhost:8765/ui/ (with a "next step" button)
  python3 loop/loop.py next                        show what the next step is
  python3 loop/loop.py step                        run the next step (calibrate, optimize, evaluate or confirm)
  python3 loop/loop.py review <version> [rep]      start a run's app for a manual review
  python3 loop/loop.py approve-baseline "<note>"   make the calibration run the reference, with your review note
  python3 loop/loop.py doctor                      update the CLI, check login, Docker and quota reading
  python3 loop/loop.py eval <version> [reps]       evaluate one version outside the loop
"""
import functools
import http.server
import json
import os
import statistics
import subprocess
import sys

import quota
from common import LOGBOOK, ROOT, VERSIONS, clean_env, config, log, now, read_json, set_state, write_json
from judge import judge
from optimize import propose
from run import execute, harness_dir, run_dir, workspace


# ---------- results ----------

def versions():
    return read_json(VERSIONS, {"champion": None, "baseline": None, "versions": {}})


def save(vs):
    write_json(VERSIONS, vs)


def _pct_per_usd():
    """Calibration from every run with a valid measurement, used only to estimate runs without one."""
    ratios = []
    for f in (ROOT / "runs").glob("v*/*/r*/metrics.json"):
        m = read_json(f)
        pct = (m.get("quota_pct") or {}).get("five_hour")
        if pct and m.get("cost_usd_equiv"):
            ratios.append(pct / m["cost_usd_equiv"])
    return statistics.median(ratios) if ratios else None


def _run_quota(m, ratio):
    """5h-quota % of a run: measured if the window didn't reset mid-run, else estimated from its cost."""
    measured = (m.get("quota_pct") or {}).get("five_hour")
    if measured is not None:
        return measured, False
    if ratio and m.get("cost_usd_equiv"):
        return round(m["cost_usd_equiv"] * ratio, 2), True
    return None, True


def aggregate(version):
    """Per repetition, add up all tasks (GO only if every task is GO); then average repetitions."""
    tasks, ratio = config()["tasks"], _pct_per_usd()
    reps = []
    for rep in range(1, 100):
        rows = [(read_json(run_dir(version, t, rep) / "metrics.json"), read_json(run_dir(version, t, rep) / "judge.json"))
                for t in tasks]
        if not all(m and j for m, j in rows):
            break
        quotas = [_run_quota(m, ratio) for m, _ in rows]
        tok = lambda key: sum((m.get("tokens") or {}).get(key, 0) for m, _ in rows)
        reps.append({
            "go": all(j.get("go") is True for _, j in rows),
            "quota_pct": sum(q for q, _ in quotas) if all(q is not None for q, _ in quotas) else None,
            "quota_estimated": any(e for _, e in quotas),
            "seven_day_pct": sum((m.get("quota_pct") or {}).get("seven_day") or 0 for m, _ in rows),
            "cost_usd": sum(m.get("cost_usd_equiv") or 0 for m, _ in rows),
            "duration_s": sum(m.get("duration_s") or 0 for m, _ in rows),
            "output_tokens": tok("output_tokens"),
            "input_tokens": tok("input_tokens") + tok("cache_creation_input_tokens"),
            "cache_read_tokens": tok("cache_read_input_tokens"),
        })
    if not reps:
        return {"reps": 0}

    def mean(key):
        vals = [r[key] for r in reps if r[key] is not None]
        return round(statistics.mean(vals), 2) if len(vals) == len(reps) else None

    out = {k: mean(k) for k in ("quota_pct", "seven_day_pct", "cost_usd", "duration_s",
                                "output_tokens", "input_tokens", "cache_read_tokens")}
    out.update(reps=len(reps), go=all(r["go"] for r in reps), go_runs=[r["go"] for r in reps],
               quota_runs=[r["quota_pct"] for r in reps], quota_estimated=any(r["quota_estimated"] for r in reps))
    return out


def evaluate(version, reps, retry_on_limit=True):
    """Make sure `version` has `reps` complete repetitions (resumes whatever is already on disk)."""
    vs = versions()
    entry = vs["versions"].setdefault(version, {
        "parent": read_json(harness_dir(version) / "harness.json").get("parent"),
        "hypothesis": (harness_dir(version) / "hypothesis.md").read_text().strip(),
        "created_at": now()})
    previous = entry.get("status")
    entry["status"] = "evaluating"  # if the process dies, the loop resumes this version
    save(vs)
    for rep in range(1, reps + 1):
        for task in config()["tasks"]:
            rd = run_dir(version, task, rep)
            if not (rd / "metrics.json").exists():
                m = execute(version, task, rep, retry_on_limit)
                if m.get("hit_limit") and not retry_on_limit:
                    set_state(phase="stopped", detail="hit the 5h limit: the task is too big for one window")
                    raise SystemExit(f"{version}/{task}/r{rep} hit the 5h usage limit: the task is too big for one window")
            if not (rd / "judge.json").exists():
                judge(version, task, rep)
    vs = versions()
    vs["versions"][version].update(aggregate(version))
    vs["versions"][version]["status"] = previous if previous in ("champion", "accepted", "rejected") else "evaluated"
    save(vs)
    return vs["versions"][version]


def compare(cand, champ):
    """Quality is a GO/NO GO gate; then lower quota wins; with similar quota, faster wins."""
    cfg = config()
    if not cand.get("go"):
        return False, "NO GO de calidad"
    if cand.get("quota_pct") is None:
        return False, "sin medida de cuota"
    gain = 1 - cand["quota_pct"] / champ["quota_pct"] if champ.get("quota_pct") else 0.0
    if gain >= cfg["min_quota_gain"]:
        return True, f"cuota {cand['quota_pct']}% vs {champ['quota_pct']}% (−{gain:.0%})"
    if gain > -cfg["min_quota_gain"] and cand["duration_s"] <= champ["duration_s"] * (1 - cfg["min_time_gain"]):
        return True, f"cuota similar y más rápido ({cand['duration_s']:.0f}s vs {champ['duration_s']:.0f}s)"
    return False, f"no mejora lo suficiente: cuota {cand['quota_pct']}% vs {champ['quota_pct']}% ({-gain:+.0%})"


# ---------- logbook ----------

def kpis(v):
    return (f"GO {sum(v.get('go_runs') or [])}/{v.get('reps')} · cuota 5h {v.get('quota_pct')}%"
            f"{' (estimada)' if v.get('quota_estimated') else ''} · semanal {v.get('seven_day_pct')}% · "
            f"coste eq. ${v.get('cost_usd')} · {round((v.get('duration_s') or 0) / 60)} min · "
            f"salida {v.get('output_tokens')} tok · caché leída {v.get('cache_read_tokens')} tok")


def logbook(text):
    with open(LOGBOOK, "a") as f:
        f.write(text.rstrip() + "\n\n")


# ---------- commands ----------

def cli_version():
    return subprocess.run(["claude", "--version"], capture_output=True, text=True, env=clean_env()).stdout.strip()


def doctor():
    print("Updating Claude CLI…")
    subprocess.run(["claude", "update"], env=clean_env())
    print("CLI:", cli_version())
    auth = json.loads(subprocess.run(["claude", "auth", "status"], capture_output=True, text=True,
                                     env=clean_env()).stdout or "{}")
    print("Logged in:", auth.get("loggedIn"), auth.get("authMethod"))
    docker = subprocess.run(["docker", "info"], capture_output=True).returncode == 0
    print("Docker running:", docker)
    q = quota.read()
    print("Quota:", {k: q[k] for k in ("five_hour", "seven_day")} if q else "UNAVAILABLE")
    ok = auth.get("loggedIn") and docker and q
    print("OK" if ok else "NOT READY")
    return bool(ok)


# ---------- step-by-step driver: every step is prepared automatically, the user launches each one ----------

PIDFILE = ROOT / "runs" / "step.pid"


def running_pid():
    pid = (PIDFILE.read_text().strip() if PIDFILE.exists() else "")
    if pid.isdigit():
        try:
            os.kill(int(pid), 0)
            return int(pid)
        except OSError:
            pass
    return None


def iteration_stats(vs):
    """Finished iterations and how many in a row ended without improvement (newest last)."""
    done = [e for v, e in sorted(vs["versions"].items()) if v != vs.get("baseline")
            and e.get("status") in ("champion", "accepted", "rejected")]
    streak = 0
    for e in reversed(done):
        if e["status"] != "rejected":
            break
        streak += 1
    return len(done), streak


def next_step():
    """What the next step is, without running anything."""
    cfg, vs = config(), versions()
    if not vs.get("baseline"):
        v0 = vs["versions"].get("v000")
        if not v0 or not v0.get("reps"):
            return {"kind": "calibrate", "version": "v000", "runnable": True,
                    "text": "Calibración: ejecutar Claude Code de serie (v000) con la tarea y juzgarla."}
        return {"kind": "approve", "version": "v000", "runnable": False,
                "text": "Revisar la calibración en el chat y aprobarla como baseline."}
    for v, e in sorted(vs["versions"].items()):
        if e.get("status") in ("pending", "evaluating"):
            return {"kind": "evaluate", "version": v, "runnable": True,
                    "text": f"Ejecutar {v} con la tarea, juzgarla y compararla con el campeón {vs['champion']}."}
        if e.get("status") == "confirming":
            return {"kind": "confirm", "version": v, "runnable": True,
                    "text": f"Repetir {v} para confirmar que la mejora no es suerte."}
    iterations, streak = iteration_stats(vs)
    if iterations >= cfg["max_iterations"] or streak >= cfg["patience"]:
        return {"kind": "done", "version": vs["champion"], "runnable": False,
                "text": f"Fin: {iterations} iteraciones, {streak} seguidas sin mejora. Campeón {vs['champion']}."}
    return {"kind": "optimize", "version": None, "runnable": True,
            "text": f"Optimizador: analizar las trazas y crear la siguiente versión a partir de {vs['champion']}."}


def finalize(cand, ok, reason, result):
    vs = versions()
    champ = vs["champion"]
    vs["versions"][cand]["reason"] = reason
    if ok:
        vs["versions"][champ]["status"] = "accepted"
        vs["versions"][cand]["status"] = "champion"
        vs["champion"] = cand
    else:
        vs["versions"][cand]["status"] = "rejected"
    save(vs)
    logbook(f"**Resultado {cand}:** {'NUEVO CAMPEÓN' if ok else 'descartado'} — {reason}. {kpis(result)}")
    log(f"{cand}: {'CHAMPION' if ok else 'rejected'} — {reason}")
    if next_step()["kind"] == "done":
        closing()


def closing():
    vs = versions()
    base, best = vs["versions"][vs["baseline"]], vs["versions"][vs["champion"]]
    saving = 1 - best["quota_pct"] / base["quota_pct"] if base.get("quota_pct") and best.get("quota_pct") else None
    iterations, _ = iteration_stats(vs)
    logbook(f"## Cierre ({now()[:10]})\n\nCampeón **{vs['champion']}** tras {iterations} iteraciones. "
            f"Cuota 5h {base.get('quota_pct')}% → {best.get('quota_pct')}%"
            f"{f' (−{saving:.0%})' if saving is not None else ''}; tiempo "
            f"{round((base.get('duration_s') or 0) / 60)} → {round((best.get('duration_s') or 0) / 60)} min.")


def step():
    """Run exactly one step, then stop and wait for the user."""
    if running_pid():
        raise SystemExit("A step is already running.")
    PIDFILE.parent.mkdir(parents=True, exist_ok=True)
    PIDFILE.write_text(str(os.getpid()))
    try:
        cfg, s = config(), next_step()
        if not s["runnable"]:
            raise SystemExit(s["text"])
        if not doctor():
            raise SystemExit("Fix the doctor findings first.")
        week = ((quota.read() or {}).get("seven_day") or {}).get("pct")
        if week is not None and week >= cfg["seven_day_stop_pct"]:
            raise SystemExit(f"Weekly quota at {week}% ≥ {cfg['seven_day_stop_pct']}%: stopping.")
        vs = versions()
        if vs.get("cli_version") and vs["cli_version"] != cli_version():
            log(f"WARNING: CLI changed {vs['cli_version']} → {cli_version()}; comparisons are not like for like")
        vs["cli_version"] = cli_version()
        save(vs)
        set_state(step=s)

        if s["kind"] == "calibrate":
            result = evaluate("v000", 1, retry_on_limit=False)  # hitting the limit here means the task is too big
            log(f"calibration done: {kpis(result)}")
        elif s["kind"] == "optimize":
            cand = propose(vs["champion"])
            if cand:
                vs = versions()
                vs["versions"][cand] = {
                    "parent": read_json(harness_dir(cand) / "harness.json").get("parent"),
                    "hypothesis": (harness_dir(cand) / "hypothesis.md").read_text().strip(),
                    "created_at": now(), "status": "pending"}
                save(vs)
        elif s["kind"] == "evaluate":
            cand = s["version"]
            result = evaluate(cand, 1)
            ok, reason = compare(result, versions()["versions"][versions()["champion"]])
            if ok and cfg["confirm_runs"] > 1:
                vs = versions()
                vs["versions"][cand].update(status="confirming", reason=f"prometedora: {reason}")
                save(vs)
                log(f"{cand} looks better ({reason}): next step confirms it")
            else:
                finalize(cand, ok, reason, result)
        elif s["kind"] == "confirm":
            cand = s["version"]
            result = evaluate(cand, cfg["confirm_runs"])
            ok, reason = compare(result, versions()["versions"][versions()["champion"]])
            finalize(cand, ok, reason, result)
    finally:
        PIDFILE.unlink(missing_ok=True)
        set_state(phase="idle", detail="", step=None, next=next_step())


def review(version, rep=1):
    """Start a run's app so a human can try it (stop it with `docker compose down -v` in that folder)."""
    ws = workspace(version, config()["tasks"][0], rep)
    subprocess.run(["docker", "compose", "up", "--build", "-d"], cwd=ws)
    subprocess.run(["docker", "compose", "ps", "--format", "table {{.Service}}\t{{.Ports}}"], cwd=ws)
    print(f"\nCode: {ws}\nStop: cd {ws} && docker compose down -v")


def approve_baseline(note):
    """The user accepted the calibration run: it becomes the reference everything else is compared to."""
    vs = versions()
    base = vs["versions"]["v000"]
    vs["champion"] = vs["baseline"] = "v000"
    base["status"] = "champion"
    base["user_review"] = note
    save(vs)
    logbook(f"## v000 — baseline (Claude Code de serie, CLI {vs.get('cli_version')})\n\n"
            f"**Resultado:** referencia aprobada por el usuario. {kpis(base)}\n"
            f"**Revisión manual del usuario:** {note}\n"
            f"**Veredicto del juez en esa ejecución:** {'GO' if base.get('go') else 'NO GO'}")
    log("baseline approved: v000")
    set_state(next=next_step())


class Handler(http.server.SimpleHTTPRequestHandler):
    """Static files plus two endpoints: GET /api/next (what comes next) and POST /api/next (launch it)."""

    def _json(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith("/api/next"):
            return self._json(200, {**next_step(), "running": bool(running_pid())})
        return super().do_GET()

    def do_POST(self):
        if not self.path.startswith("/api/next"):
            return self._json(404, {"error": "not found"})
        if running_pid():
            return self._json(409, {"error": "Ya hay un paso en marcha."})
        s = next_step()
        if not s["runnable"]:
            return self._json(409, {"error": s["text"]})
        with open(ROOT / "runs" / "step.log", "a") as out:
            subprocess.Popen([sys.executable, "-u", str(ROOT / "loop" / "loop.py"), "step"], cwd=ROOT,
                             stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        return self._json(202, {"started": s})

    def log_message(self, *args):
        pass


def ui(port=8765):
    print(f"UI: http://localhost:{port}/ui/")
    http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Handler, directory=str(ROOT))).serve_forever()


if __name__ == "__main__":
    cmd, args = (sys.argv[1] if len(sys.argv) > 1 else ""), sys.argv[2:]
    if cmd == "doctor":
        doctor()
    elif cmd == "next":
        print(json.dumps(next_step(), ensure_ascii=False, indent=2))
    elif cmd == "step":
        step()
    elif cmd == "review":
        review(args[0], int(args[1]) if len(args) > 1 else 1)
    elif cmd == "approve-baseline":
        approve_baseline(" ".join(args))
    elif cmd == "eval":
        print(json.dumps(evaluate(args[0], int(args[1]) if len(args) > 1 else 1), indent=2))
    elif cmd == "ui":
        ui()
    else:
        print(__doc__)
