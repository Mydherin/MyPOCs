"""Subscription quota: read the % used of the 5-hour and 7-day windows, the same figures `/usage` shows.

The access token is read from where Claude Code keeps it (macOS keychain or ~/.claude/.credentials.json),
used only against Anthropic's own usage endpoint, and never printed or stored.
"""
import json
import os
import subprocess
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

URL = "https://api.anthropic.com/api/oauth/usage"


def _token():
    if os.environ.get("HX_OAUTH_TOKEN"):
        return os.environ["HX_OAUTH_TOKEN"]
    raw = None
    try:
        raw = subprocess.run(["security", "find-generic-password", "-s", "Claude Code-credentials", "-w"],
                             capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        pass
    if not raw:
        f = Path.home() / ".claude" / ".credentials.json"
        raw = f.read_text() if f.exists() else None
    if not raw:
        return None
    try:
        return json.loads(raw)["claudeAiOauth"]["accessToken"]
    except Exception:
        return None


CACHE = Path.home() / ".cache" / "harness-optimization" / "quota.json"
CACHE_S = 60  # the usage endpoint rate-limits; back-to-back reads reuse the last one


def _fetch(token):
    req = urllib.request.Request(URL, headers={
        "Authorization": f"Bearer {token}",
        "anthropic-beta": "oauth-2025-04-20",
        "User-Agent": "harness-optimization",
    })
    for _ in range(4):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code != 429:
                return None
            time.sleep(min(int(e.headers.get("retry-after") or 60), 600) + 2)
        except Exception:
            time.sleep(10)
    return None


def read(fresh=False):
    """Return {'five_hour': {'pct', 'resets_at'}, 'seven_day': {...}, 'at'} or None if unavailable.

    `fresh=True` is for measurements: it never reuses the cache and waits out rate limits.
    """
    if not fresh and CACHE.exists():
        cached = json.loads(CACHE.read_text())
        if time.time() - cached.get("at", 0) < CACHE_S:
            return cached
    token = _token()
    data = _fetch(token) if token else None
    if data is None:
        return None
    out = {"at": time.time()}
    for key in ("five_hour", "seven_day"):
        w = data.get(key) or {}
        out[key] = {"pct": w.get("utilization"), "resets_at": w.get("resets_at")}
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(out))
    return out


def delta(before, after):
    """Quota % consumed between two readings. A window that reset in between makes its delta invalid."""
    res = {}
    for key in ("five_hour", "seven_day"):
        b, a = (before or {}).get(key) or {}, (after or {}).get(key) or {}
        ok = (b.get("pct") is not None and a.get("pct") is not None
              and abs(_ts(b.get("resets_at")) - _ts(a.get("resets_at"))) < 300 and a["pct"] >= b["pct"])
        res[key] = round(a["pct"] - b["pct"], 2) if ok else None
    return res


def _ts(iso):
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() if iso else 0


def seconds_until_reset(reading, key="five_hour"):
    ts = _ts(((reading or {}).get(key) or {}).get("resets_at"))
    return max(0, ts - time.time()) if ts else 0
