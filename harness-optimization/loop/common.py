"""Shared paths, config, JSON helpers and the isolated `claude -p` launcher."""
import json
import os
import signal
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TASKS = ROOT / "tasks"
HARNESSES = ROOT / "harnesses"
RUNS = ROOT / "runs"
PROMPTS = ROOT / "prompts"
WORKSPACES = Path.home() / ".cache" / "harness-optimization" / "ws"  # outside the repo on purpose
STATE = RUNS / "state.json"
VERSIONS = RUNS / "versions.json"
LOGBOOK = ROOT / "LOGBOOK.md"


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def read_json(path, default=None):
    path = Path(path)
    if not path.exists():
        return default
    return json.loads(path.read_text())


def write_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False))
    tmp.replace(path)


def config() -> dict:
    return read_json(ROOT / "loop.json")


def set_state(**fields):
    state = read_json(STATE, {})
    state.update(fields, updated_at=now())
    write_json(STATE, state)


def log(msg: str):
    line = f"[{datetime.now():%H:%M:%S}] {msg}"
    print(line, flush=True)
    state = read_json(STATE, {})
    state["log"] = (state.get("log", []) + [line])[-200:]
    write_json(STATE, state)


def clean_env() -> dict:
    """Environment without anything inherited from a parent Claude session (proxy, host auth, flags)."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(("CLAUDE", "ANTHROPIC", "MCP"))}
    token = os.environ.get("HX_OAUTH_TOKEN")  # optional: long-lived token from `claude setup-token`
    if token:
        env["CLAUDE_CODE_OAUTH_TOKEN"] = token
    return env


def run_claude(prompt: str, cwd: Path, transcript: Path, *, model=None, effort=None,
               extra_args=(), timeout_s=3600, on_tick=None) -> dict:
    """Run `claude -p` isolated from user settings/MCP, stream to `transcript`, return the result message."""
    cmd = ["claude", "-p", prompt, "--output-format", "stream-json", "--verbose",
           "--setting-sources", "project,local", "--strict-mcp-config",
           "--no-session-persistence", "--permission-mode", "bypassPermissions"]
    if model:
        cmd += ["--model", model]
    if effort:
        cmd += ["--effort", effort]
    mcp = cwd / ".mcp.json"
    if mcp.exists():
        cmd += ["--mcp-config", str(mcp)]
    cmd += list(extra_args)

    transcript.parent.mkdir(parents=True, exist_ok=True)
    start = time.time()
    timed_out = False
    with open(transcript, "w") as out:
        proc = subprocess.Popen(cmd, cwd=cwd, env=clean_env(), stdin=subprocess.DEVNULL,
                                stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        while proc.poll() is None:
            time.sleep(10)
            if on_tick:
                on_tick(time.time() - start)
            if time.time() - start > timeout_s:
                timed_out = True
                os.killpg(proc.pid, signal.SIGTERM)
                time.sleep(10)
                if proc.poll() is None:
                    os.killpg(proc.pid, signal.SIGKILL)
                break
        proc.wait()

    result = {}
    for line in transcript.read_text(errors="replace").splitlines():
        if line.startswith("{") and '"type":"result"' in line.replace(" ", ""):
            try:
                result = json.loads(line)
            except json.JSONDecodeError:
                pass
    result["_wall_s"] = round(time.time() - start, 1)
    result["_timed_out"] = timed_out
    result["_exit_code"] = proc.returncode
    return result
