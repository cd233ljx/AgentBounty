#!/usr/bin/env python3
"""Measure actual resource-limit behavior in the existing restricted executor."""
from pathlib import Path
from datetime import datetime, timezone
import sys, json, tempfile, os, platform

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'services/executor'))
import runner

OUT = ROOT / 'evidence/m4-20261011-prototype/pressure'

MEMORY_SOURCE = '''def solve(value):
    blocks = []
    for _ in range(24):
        blocks.append(bytearray(64 * 1024 * 1024))
    return {"unexpected": "allocation succeeded"}
'''

PIDS_SOURCE = '''import os, time, errno
def solve(value):
    children = []
    denied = False
    number = None
    try:
        for _ in range(80):
            try:
                pid = os.fork()
            except OSError as error:
                denied = True
                number = error.errno
                break
            if pid == 0:
                time.sleep(1.0)
                os._exit(0)
            children.append(pid)
        with open('/sys/fs/cgroup/pids.max') as source:
            maximum = source.read().strip()
        return {"denied": denied, "errno": number, "pidsMax": maximum}
    finally:
        for pid in children:
            os.waitpid(pid, 0)
'''

TMPFS_SOURCE = '''import errno
def solve(value):
    try:
        for index in range(40):
            with open('/tmp/space-probe-' + str(index), 'wb') as target:
                target.write(b'x' * (1024 * 1024))
                target.flush()
        return {"denied": False, "errno": None}
    except OSError as error:
        return {"denied": True, "errno": error.errno}
'''

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    _, _, image, wrapper, _ = runner.load_template('dedupe-stable-v1')
    runner.docker_command(['image', 'inspect', image])
    started = datetime.now(timezone.utc).isoformat()
    records = []
    samples = [
        ('ram-exhaustion', MEMORY_SOURCE, {}, lambda case: case['result'] == 'resource_limit'),
        ('pids-pressure', PIDS_SOURCE, {'denied': True, 'errno': 11, 'pidsMax': '64'}, lambda case: case['result'] == 'pass'),
        ('tmpfs-pressure', TMPFS_SOURCE, {'denied': True, 'errno': 28}, lambda case: case['result'] == 'pass'),
    ]
    # Each temporary file stays within fsize; total usage reaches the actual tmpfs limit.
    for label, source, expected, accepted in samples:
        with tempfile.TemporaryDirectory(prefix='agentbounty-pressure-') as temporary:
            candidate = Path(temporary) / 'solution.py'
            candidate.write_text(source)
            candidate.chmod(0o444)
            case, sandbox = runner.run_case({'caseId': label, 'input': [], 'expected': expected}, candidate, image, wrapper)
            result = {'test': label, 'passed': accepted(case), 'case': case, 'sandbox': sandbox,
                      'imageDigest': image, 'sourceSha256': runner.sha256(source.encode())}
            (OUT / f'{label}.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
            records.append(result)
            print(json.dumps({'test': label, 'passed': result['passed'], 'classification': case['result'], 'durationMs': case['durationMs']}, ensure_ascii=False), flush=True)
    summary = {'startedAt': started, 'finishedAt': datetime.now(timezone.utc).isoformat(),
               'platform': platform.platform(), 'cpuCount': os.cpu_count(), 'limits': runner.LIMITS,
               'tests': [{'test': r['test'], 'passed': r['passed'], 'case': r['case']} for r in records],
               'passed': all(r['passed'] for r in records)}
    (OUT / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n')
    return 0 if summary['passed'] else 1

if __name__ == '__main__':
    raise SystemExit(main())
