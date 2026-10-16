#!/usr/bin/env python3
"""Retain every local HTTP sample and calculate nearest-rank latency statistics."""
from pathlib import Path
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor, as_completed
import argparse, hashlib, json, math, os, platform, subprocess, time, urllib.request, urllib.error

ROOT = Path(__file__).resolve().parents[1]

def utc():
    return datetime.now(timezone.utc).isoformat()

def machine():
    memory = {}
    for line in Path('/proc/meminfo').read_text().splitlines():
        key, value = line.split(':', 1)
        if key in ('MemTotal', 'MemAvailable'):
            memory[key] = value.strip()
    cpu = next((line.split(':', 1)[1].strip() for line in Path('/proc/cpuinfo').read_text().splitlines() if line.startswith('model name')), platform.machine())
    return {'platform': platform.platform(), 'cpuModel': cpu, 'logicalCpuCount': os.cpu_count(),
            'memory': memory, 'gitHead': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()}

def sample(base, path, number, concurrency):
    started = time.perf_counter()
    status = None
    size = 0
    error = None
    headers = {}
    try:
        request = urllib.request.Request(base + path, headers={'Accept': 'application/json', 'Cache-Control': 'no-cache'})
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(request, timeout=20) as response:
            status = response.status
            headers = {'cacheControl': response.headers.get('Cache-Control')}
            raw = response.read(4 * 1024 * 1024 + 1)
            size = len(raw)
            if size > 4 * 1024 * 1024:
                raise ValueError('bounded response exceeded')
            json.loads(raw)
    except urllib.error.HTTPError as failure:
        status = failure.code
        error = 'HTTP error'
    except (OSError, ValueError) as failure:
        error = type(failure).__name__
    return {'number': number, 'path': path, 'concurrency': concurrency, 'at': utc(),
            'elapsedMs': (time.perf_counter() - started) * 1000, 'status': status,
            'bytes': size, 'error': error, **headers}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', default='http://127.0.0.1:8787')
    parser.add_argument('--job-id', required=True)
    parser.add_argument('--run-id')
    parser.add_argument('--samples', type=int, default=100)
    parser.add_argument('--output', default='evidence/m4-20261011-prototype/performance')
    args = parser.parse_args()
    if args.base != 'http://127.0.0.1:8787' or not args.job_id.isdecimal() or not 20 <= args.samples <= 500:
        parser.error('Only the fixed local prototype and bounded sample count are supported')
    paths = ['/relay/jobs?limit=20', '/relay/jobs/' + args.job_id, '/evidence/jobs/' + args.job_id]
    if args.run_id:
        paths.append('/runs/' + args.run_id)
    out = (ROOT / args.output).resolve()
    if not out.is_relative_to(ROOT / 'evidence/m4-20261011-prototype'):
        parser.error('Measurement output must stay in the new prototype evidence root')
    if out.exists() and any(out.iterdir()):
        parser.error('Use a new output directory to preserve earlier measurements')
    out.mkdir(parents=True, exist_ok=True)
    source_paths = ['scripts/prototype-measure.py', 'plugin/src/local/prototype/runtime.ts',
                    'plugin/src/local/prototype/server.ts', 'plugin/src/local/verify-scripted.ts',
                    'plugin/dist/local/prototype/runtime.js', 'plugin/dist/local/prototype/server.js',
                    'plugin/dist/local/verify-scripted.js']
    source_hashes = {path: hashlib.sha256((ROOT / path).read_bytes()).hexdigest() for path in source_paths}
    started = utc()
    warmup = [sample(args.base, path, index + 1, 1) for path in paths for index in range(10)]
    raw = []
    aggregates = []
    for path in paths:
        for concurrency in (1, 5):
            phase_start = time.perf_counter()
            with ThreadPoolExecutor(max_workers=concurrency) as pool:
                futures = [pool.submit(sample, args.base, path, n + 1, concurrency) for n in range(args.samples)]
                rows = [future.result() for future in as_completed(futures)]
            rows.sort(key=lambda row: row['number'])
            raw.extend(rows)
            success = sorted(row['elapsedMs'] for row in rows if row['status'] == 200 and row['error'] is None)
            nearest = lambda fraction: success[math.ceil(fraction * len(success)) - 1] if success else None
            elapsed = time.perf_counter() - phase_start
            result = {'path': path, 'concurrency': concurrency, 'requests': len(rows), 'success': len(success),
                      'errors': len(rows) - len(success), 'medianMs': nearest(.5), 'p95Ms': nearest(.95),
                      'maxMs': max(success) if success else None, 'meanMs': sum(success) / len(success) if success else None,
                      'windowSeconds': elapsed, 'observedRequestsPerSecond': len(rows) / elapsed,
                      'p95TargetUnder1000Ms': bool(success and nearest(.95) < 1000)}
            aggregates.append(result)
            print(json.dumps(result, ensure_ascii=False), flush=True)
    (out / 'requests.ndjson').write_text(''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in raw))
    (out / 'warmup.ndjson').write_text(''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in warmup))
    summary = {'startedAt': started, 'finishedAt': utc(), 'machine': machine(), 'base': args.base,
               'jobId': args.job_id, 'runId': args.run_id, 'warmupPerRoute': 10, 'samplesPerRouteAndLoad': args.samples,
               'p95Method': 'nearest rank: ordered successful latency at ceil(0.95*n); failures reported separately',
               'cache': 'HTTP requests no-cache; production server settings retained', 'sourceSha256': source_hashes, 'results': aggregates,
               'allHttpPassed': all(result['errors'] == 0 for result in aggregates),
               'allP95TargetsPassed': all(result['p95TargetUnder1000Ms'] for result in aggregates)}
    (out / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n')
    return 0 if summary['allHttpPassed'] else 1

if __name__ == '__main__':
    raise SystemExit(main())
