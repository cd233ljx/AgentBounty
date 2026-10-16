#!/usr/bin/env python3
"""Run a check with its actual command, exit status, timestamps and unmodified log."""
from pathlib import Path
from datetime import datetime, timezone
import argparse, subprocess, json, hashlib, os, sys

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'evidence/m4-20261011-prototype/commands'

def now():
    return datetime.now(timezone.utc).isoformat()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--label', required=True)
    parser.add_argument('--cwd', default='.')
    parser.add_argument('command', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ['--'] else args.command
    if not command or not all(character.isalnum() or character in '_-.' for character in args.label):
        parser.error('a safe label and explicit command are required')
    OUT.mkdir(parents=True, exist_ok=True)
    label = args.label + '-' + datetime.now(timezone.utc).strftime('%H%M%S%f')
    log = OUT / (label + '.log')
    started = now()
    with log.open('wb') as target:
        process = subprocess.Popen(command, cwd=ROOT / args.cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   env=os.environ.copy())
        for chunk in iter(lambda: process.stdout.read(8192), b''):
            target.write(chunk)
            target.flush()
            sys.stdout.buffer.write(chunk)
            sys.stdout.buffer.flush()
        result = process.wait()
    metadata = {'label': args.label, 'command': command, 'cwd': args.cwd, 'startedAt': started, 'finishedAt': now(),
                'exitCode': result, 'status': 'PASS' if result == 0 else 'FAIL', 'log': str(log.relative_to(ROOT)),
                'logSha256': hashlib.sha256(log.read_bytes()).hexdigest()}
    (OUT / (label + '.json')).write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(metadata, ensure_ascii=False), file=sys.stderr)
    return result

if __name__ == '__main__':
    raise SystemExit(main())
