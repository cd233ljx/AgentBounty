#!/usr/bin/env python3
"""Capture real command output, exit status and duration without shell evaluation."""
import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[1]
if len(sys.argv) < 4 or sys.argv[2] != "--" or not re.fullmatch(r"[a-z0-9-]+", sys.argv[1]):
    raise SystemExit("Usage: record-demo-check.py LABEL -- COMMAND [ARGS...]")
evidence_root = (root / "evidence").resolve()
target = (root / os.environ.get("AGENTBOUNTY_EVIDENCE_DIR", "evidence/m2-20261010-demo")).resolve()
if target == evidence_root or not target.is_relative_to(evidence_root):
    raise SystemExit("AGENTBOUNTY_EVIDENCE_DIR must point to a directory inside this project's evidence/")
target.mkdir(parents=True, exist_ok=True)
label = sys.argv[1]
log = target / (label + ".log")
metadata = target / (label + ".json")
if log.exists() or metadata.exists():
    raise SystemExit("Evidence label already exists; use a new label, do not overwrite history")
started = datetime.datetime.now(datetime.timezone.utc).isoformat()
begin = time.monotonic()
with log.open("xb") as output:
    process = subprocess.run(sys.argv[3:], cwd=root, stdout=output, stderr=subprocess.STDOUT, check=False)
metadata.write_text(json.dumps({"command": sys.argv[3:], "startedAt": started,
    "finishedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "durationSeconds": round(time.monotonic() - begin, 3), "exitCode": process.returncode,
    "result": "PASS" if process.returncode == 0 else "FAIL", "log": log.name}, ensure_ascii=False, indent=2) + "\n")
print(json.dumps({"label": label, "exitCode": process.returncode, "log": str(log)}, ensure_ascii=False))
raise SystemExit(process.returncode)
