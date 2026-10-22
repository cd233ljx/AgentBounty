"""Keep the command, unmodified output and exit status of a delivery check."""
from datetime import datetime, timezone
from pathlib import Path
import argparse
import hashlib
import json
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[3]
OUT = Path(__file__).resolve().parents[1] / "checks"


def now():
    return datetime.now(timezone.utc).isoformat()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("label")
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if not args.command or not args.label or any(not (c.isalnum() or c in "_-") for c in args.label):
        parser.error("a safe label and an explicit command are required")
    OUT.mkdir(parents=True, exist_ok=True)
    log = OUT / (args.label + ".log")
    started = now()
    with log.open("xb") as target:
        process = subprocess.Popen(args.command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        for line in iter(process.stdout.readline, b""):
            target.write(line)
            target.flush()
            sys.stdout.buffer.write(line)
            sys.stdout.buffer.flush()
        code = process.wait()
    metadata = {
        "command": args.command, "cwd": ".", "startedAt": started, "finishedAt": now(),
        "exitCode": code, "status": "PASS" if code == 0 else "FAIL",
        "log": str(log.relative_to(ROOT)), "logSha256": hashlib.sha256(log.read_bytes()).hexdigest(),
        "environment": {name: os.environ[name] for name in ("AGENTBOUNTY_BUILD_DIR", "RUN_EXECUTOR_DOCKER_TESTS") if name in os.environ},
    }
    with (OUT / (args.label + ".json")).open("x") as target:
        json.dump(metadata, target, ensure_ascii=False, indent=2)
        target.write("\n")
    print(json.dumps(metadata, ensure_ascii=False))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
