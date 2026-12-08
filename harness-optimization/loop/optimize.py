"""Optimizer step: a Claude session reads the history and creates the next harness version (one hypothesis)."""
import quota
from common import HARNESSES, PROMPTS, ROOT, RUNS, config, log, read_json, run_claude, set_state, write_json
from run import harness_dir, wait_for_quota


def next_id():
    nums = [int(p.name[1:4]) for p in HARNESSES.glob("v[0-9][0-9][0-9]*")]
    return f"v{max(nums) + 1:03d}"


def propose(champion):
    cfg = config()
    new = next_id()
    prompt = (PROMPTS / "optimizer.md").read_text().format(
        champion=champion,
        champion_dir=harness_dir(champion).relative_to(ROOT), new_id=new)
    before = wait_for_quota("optimize")
    set_state(phase="optimizing", version=new, task=None, rep=None, detail=f"from {champion}")
    log(f"optimizer: proposing {new} from {champion}")
    res = run_claude(prompt, ROOT, RUNS / "_optimizer" / f"{new}.jsonl", model=cfg["optimizer"]["model"],
                     effort=cfg["optimizer"]["effort"], timeout_s=cfg["optimizer"]["timeout_min"] * 60,
                     on_tick=lambda s: set_state(elapsed_s=int(s)))
    created = sorted(HARNESSES.glob(f"{new}*"))
    if not created or not (created[0] / "harness.json").exists():
        log(f"optimizer: no valid harness created ({(res.get('result') or '')[:200]})")
        return None
    write_json(RUNS / "_optimizer" / f"{new}.json",
               {"overhead_quota_pct": quota.delta(before, quota.read(fresh=True)), "result": res.get("result")})
    log(f"optimizer: created {created[0].name}")
    return new
