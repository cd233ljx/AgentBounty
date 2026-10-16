#!/usr/bin/env python3
"""Run independent prototype jobs serially; preserve failed attempts and raw logs."""
from pathlib import Path
from datetime import datetime, timezone
import argparse, subprocess, json, hashlib, time, sys

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'evidence/m4-20261011-prototype'

def utc():
    return datetime.now(timezone.utc).isoformat()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--mode', choices=['scripted', 'live'], required=True)
    parser.add_argument('--per-template', type=int, required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    out = ROOT / args.output
    if not out.resolve().is_relative_to(BASE.resolve()) or not 1 <= args.per_template <= 10:
        parser.error('A new M4 evidence directory and 1..10 repetitions per template are required')
    out.mkdir(parents=True, exist_ok=False)
    summary = {'schemaVersion': 'agentbounty.prototype-repetitions.v1', 'mode': args.mode,
               'startedAt': utc(), 'finishedAt': None, 'plannedPerTemplate': args.per_template,
               'planned': args.per_template * 2, 'cases': [], 'status': 'RUNNING',
               'sampling': 'All scheduled jobs, alternating frozen templates; no omitted failed attempts or automatic retries.'}
    def save():
        (out / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n')
    save()
    templates = ['dedupe-stable-v1', 'merge-intervals-v1']
    for number in range(args.per_template * 2):
        template = templates[number % 2]
        argv = ['./scripts/with-env.sh', 'node', 'plugin/dist/local/prototype/runtime.js',
                'run-new', template, 'success', args.mode]
        prefix = f'{number + 1:02d}-{template}'
        log = out / (prefix + '.log')
        started = utc()
        clock = time.perf_counter()
        with log.open('wb') as stream:
            result = subprocess.run(argv, cwd=ROOT, stdout=stream, stderr=subprocess.STDOUT)
        run_id = None
        for line in log.read_text(errors='replace').splitlines():
            try:
                item = json.loads(line)
                if isinstance(item, dict) and item.get('runId'):
                    run_id = item['runId']
                    break
            except ValueError:
                pass
        row = {'number': number + 1, 'templateId': template, 'mode': args.mode, 'command': argv,
               'startedAt': started, 'finishedAt': utc(), 'commandSeconds': time.perf_counter() - clock,
               'exitCode': result.returncode, 'runId': run_id, 'log': str(log.relative_to(ROOT)),
               'logSha256': hashlib.sha256(log.read_bytes()).hexdigest()}
        if run_id:
            path = BASE / 'runtime' / run_id / 'evidence.json'
            run = json.loads(path.read_text())
            row.update({'source': str(path.relative_to(ROOT)), 'sourceSha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                        'jobId': (run.get('scope') or {}).get('jobId'), 'status': run['status'], 'stage': run['stage'],
                        'modelCalls': run['modelCalls'], 'publicTests': (run.get('publicTests') or {}).get('summary'),
                        'privateTests': (run.get('verification') or {}).get('summary'), 'transactions': len(run['transactions']),
                        'uniqueTransactionHashes': len(set(tx['hash'] for tx in run['transactions'])),
                        'businessSeconds': (datetime.fromisoformat(run.get('finishedAt', utc()).replace('Z', '+00:00')) -
                                            datetime.fromisoformat(run['startedAt'].replace('Z', '+00:00'))).total_seconds(),
                        'balanceBefore': run.get('balanceBefore'), 'balanceAfter': run.get('balanceAfter'),
                        'failure': run.get('failure'), 'settlement': run.get('settlement'),
                        'model': run.get('model')})
        row['passed'] = bool(result.returncode == 0 and row.get('status') == 'PASS' and row.get('stage') == 'Completed'
                             and row.get('uniqueTransactionHashes') == 6 and (row.get('settlement') or {}).get('verified'))
        summary['cases'].append(row)
        save()
        print(json.dumps({key: row.get(key) for key in ['number', 'templateId', 'jobId', 'runId', 'passed', 'stage', 'modelCalls', 'businessSeconds']}, ensure_ascii=False), flush=True)
    summary['finishedAt'] = utc()
    summary['passed'] = sum(case['passed'] for case in summary['cases'])
    summary['status'] = 'PASS' if summary['passed'] == summary['planned'] else 'FAIL'
    save()
    print(json.dumps({'mode': args.mode, 'passed': summary['passed'], 'planned': summary['planned'], 'summary': str((out / 'summary.json').relative_to(ROOT))}, ensure_ascii=False), flush=True)
    return 0 if summary['status'] == 'PASS' else 1

if __name__ == '__main__':
    raise SystemExit(main())
