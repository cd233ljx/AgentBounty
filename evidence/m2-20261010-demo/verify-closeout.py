#!/usr/bin/env python3
"""Offline consistency check of preserved evidence, not a new business execution."""
import hashlib
import json
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[2]
base = root / 'evidence/m2-20261010-demo'


def read(path):
    return json.loads(path.read_text())


def check(condition, detail):
    if not condition:
        raise AssertionError(detail)
    print('PASS: ' + detail)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


for line in (root / 'docs/spec-bundle/SHA256SUMS').read_text().splitlines():
    expected, name = line.split('  ', 1)
    check(digest(root / 'docs/spec-bundle' / name) == expected, 'original specification bundle: ' + name)
check((root / 'docs/SPEC.md').read_bytes() == (root / 'docs/spec-bundle/AgentBounty_SPEC_v1.0.md').read_bytes(), 'SPEC remains byte-identical')

source_lines = (base / 'SOURCE_SHA256SUMS').read_text().splitlines()
for line in source_lines:
    expected, name = line.split('  ', 1)
    check(digest(root / name) == expected, 'source SHA256: ' + name)

acceptance = read(root / 'docs/ACCEPTANCE_STATUS.json')
check([c['id'] for c in acceptance['cases']] == [f'AC-{i:02d}' for i in range(1, 41)], 'all forty acceptance IDs retained')
counts = {s: sum(c['status'] == s for c in acceptance['cases']) for s in ('PASS', 'FAIL', 'NOT_RUN')}
check(acceptance['summary'] == {'pass': counts['PASS'], 'fail': counts['FAIL'], 'notRun': counts['NOT_RUN']} == {'pass': 26, 'fail': 0, 'notRun': 14}, 'acceptance counts agree')
for case in acceptance['cases']:
    for path in case['evidencePaths'] + case.get('partialEvidencePaths', []):
        check((root / path).is_file(), case['id'] + ' referenced evidence exists: ' + path)
    if case['status'] == 'PASS':
        check(bool(case['actualResult'] and case['evidencePaths'] and case['command']), case['id'] + ' has actual result, command and evidence')
for case in acceptance['cases']:
    if case['id'] in {'AC-21', 'AC-22', 'AC-23', 'AC-26', 'AC-27', 'AC-28', 'AC-29', 'AC-30', 'AC-32', 'AC-34', 'AC-36', 'AC-37', 'AC-39'}:
        check(case['status'] == 'NOT_RUN', 'uncompleted acceptance retained: ' + case['id'])

summary = read(base / 'final-summary.json')
runs = [read(p) for p in sorted((base / 'runs').glob('*/evidence.json'))]
check(len(runs) == 3 and all(r['status'] == 'PASS' and r['mode'] == 'scripted' and r['modelCalls'] == 0 for r in runs), 'three actual scripted runs, model calls zero')
check(summary['totals'] == {'runs': 3, 'transactions': 18, 'artifactReferences': 18}, 'run/transaction/artifact-reference totals')
check(len({t['hash'] for r in runs for t in r['transactions']}) == 18, 'eighteen distinct transaction hashes')
for run in runs:
    check(len(run['transactions']) == 6 and len(run['artifacts']) == 6 and run['settlement']['verified'], 'confirmed run bindings: ' + run['runId'])
    recovery = root / 'recovery' / run['scope']['environmentId'] / ('job-' + run['scope']['jobId'] + '.json')
    check(recovery.is_file(), 'scoped recovery exists: ' + run['scope']['jobId'])
    delta = {k: int(run['balanceAfter'][k]) - int(run['balanceBefore'][k]) for k in run['balanceBefore']}
    expected = {'client': -100000000, 'provider': 90000000, 'evaluator': 5000000, 'treasury': 5000000, 'escrow': 0} if run['scenario'] == 'success' else {k: 0 for k in delta}
    check(delta == expected, 'actual archived balance changes: ' + run['scope']['jobId'])

executor = (base / 'executor-entry-final.log').read_text()
check('Ran 11 tests' in executor and '\nOK\n' in executor and 'skipped' not in executor, 'eleven executor tests, zero skips, actual final log')
integration = (base / 'scripted-e2e-final.log').read_text()
check('# pass 9' in integration and '# fail 0' in integration and 'OK (skipped=6)' in integration, 'nine storage passes and historical six skips preserved')
check('RUN_EXECUTOR_DOCKER_TESTS=1 $(ENV) python' in (root / 'Makefile').read_text(), 'Make entry now enables Docker tests')
browser = read(base / 'browser-checks.json')
check(browser['status'] == 'PASS' and len(browser['checks']) == 19 and all(c['status'] == 'PASS' for c in browser['checks']), 'nineteen browser checks passed')
failed_browser = [p for p in base.glob('browser-checks-*.json') if read(p)['status'] == 'FAIL']
check(len(failed_browser) == 4, 'four historical browser failures preserved')
for shot in browser['screenshots']:
    check((base / shot['path']).is_file(), 'actual browser screenshot retained: ' + shot['path'])
check(read(base / 'api-offline.json')['status'] == 503, 'actual offline HTTP 503 retained')
scan = read(sorted(base.glob('delivery-check-*.json'))[-1])
check(scan['secretScan']['result'] == 'PASS' and not scan['secretScan']['hits'] and len(scan['baselineChecks']) == 7, 'seven frozen baseline files and scoped known-key scan passed')
check(all(s['State'] == 'exited' for s in summary['services']) and summary['dataRetained'] and not summary['fullM2M3P0Complete'], 'stopped services and explicit incomplete product scope')
result = subprocess.run(['git', 'diff', '--check'], cwd=root, capture_output=True, text=True, check=False)
check(result.returncode == 0, 'git diff whitespace check')
print(json.dumps({'result': 'PASS', 'sourceFiles': len(source_lines), 'acceptance': acceptance['summary'], 'runs': 3, 'businessExecutionRepeated': False}))
