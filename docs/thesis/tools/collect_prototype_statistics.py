"""Read actual M4 archives and derive auditable thesis statistics; never query services."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib, json, math, statistics, argparse, re
ROOT = Path(__file__).resolve().parents[3]
M4 = ROOT / 'evidence/m4-20261011-prototype'
OUT = ROOT / 'docs/thesis/prototype-experiment-data.json'
UUID = re.compile(r'^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$', re.I)
SOURCES = {}

def source(path):
    path = Path(path)
    rel = path.relative_to(ROOT).as_posix()
    raw = path.read_bytes()
    SOURCES[rel] = {'sha256': hashlib.sha256(raw).hexdigest(), 'bytes': len(raw)}
    return json.loads(raw)

def archived_lines(path):
    raw=path.read_bytes(); relative=path.relative_to(ROOT).as_posix()
    SOURCES[relative]={'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)}
    return [json.loads(line) for line in raw.decode('utf8').splitlines() if line.strip()]

def archived_module_checks():
    entries=[]
    fixed=[('contracts',M4/'contracts-test.log','foundry'),('executor',M4/'executor-test.log','unittest'),('journal',M4/'runtime-journal-unit.log','node')]
    for label,prefixes in [('adapter-wallet',['adapter-wallet-controls-','adapter-wallet-final-']),('prototype-api-mcp',['prototype-unit-mcp-']),('recovery-module',['recovery-module-regression-']),('prototype-final',['modules-controls-final-','final-module-checks-']),('frontend-control-state',['frontend-control-state-'])]:
        for prefix in prefixes:
            candidates=sorted((M4/'commands').glob(prefix+'*.log'))
            if candidates:
                fixed.append((label,candidates[-1],'node'))
                break
    for label,path,kind in fixed:
        if not path.exists():continue
        raw=path.read_bytes();rel=path.relative_to(ROOT).as_posix();SOURCES[rel]={'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)}
        content=raw.decode('utf8');counts=None
        if kind=='node':
            fields={field:re.findall(r'^# '+field+r' (\d+)$',content,re.M) for field in ['tests','pass','fail','skipped']}
            if all(fields.values()):counts={key:int(fields[field][-1]) for key,field in [('total','tests'),('passed','pass'),('failed','fail'),('skipped','skipped')]}
        elif kind=='foundry':
            match=re.search(r'(\d+) tests passed, (\d+) failed, (\d+) skipped',content)
            if match:counts={'total':sum(int(v) for v in match.groups()),'passed':int(match[1]),'failed':int(match[2]),'skipped':int(match[3])}
        else:
            match=re.search(r'Ran (\d+) tests',content)
            if match and re.search(r'^OK\s*$',content,re.M):counts={'total':int(match[1]),'passed':int(match[1]),'failed':0,'skipped':0}
        if counts:entries.append({'module':label,'runner':kind,'sourcePath':rel,**counts})
    return entries

def audit_http(performance, directory):
    path=directory/'requests.ndjson'
    if not path.exists(): return {'status':'NO_RAW_ARCHIVE'}
    rows=archived_lines(path)
    for result in performance['results']:
        selected=[row for row in rows if row['path']==result['path'] and row['concurrency']==result['concurrency']]
        if len(selected)!=result['requests'] or len(set(row['number'] for row in selected))!=len(selected): raise ValueError('HTTP sample count mismatch')
        successful=sorted(row['elapsedMs'] for row in selected if row['status']==200 and row['error'] is None)
        if len(successful)!=result['success'] or len(selected)-len(successful)!=result['errors']: raise ValueError('HTTP response count mismatch')
        for metric,fraction in [('p95Ms',.95),('medianMs',.5)]:
            expected=successful[math.ceil(fraction*len(successful))-1] if successful else None
            actual=result[metric]
            if expected is None and actual is not None or expected is not None and (actual is None or abs(expected-actual)>1e-8): raise ValueError('HTTP quantile differs from archived requests')
    return {'status':'PASS','rawRequests':len(rows),'sourcePath':path.relative_to(ROOT).as_posix(),'medianMethod':'nearest rank ceil(0.5*n)', 'p95Method':'nearest rank ceil(0.95*n) among HTTP200 valid JSON; errors counted separately'}

def audit_measurement_source_bindings(performance):
    bindings=performance.get('sourceSha256') or {}
    if not bindings:return {'status':'NOT_RECORDED','files':0}
    for relative,expected in bindings.items():
        path=ROOT/relative
        if not path.resolve().is_relative_to(ROOT.resolve()):raise ValueError('Unsafe measurement source binding')
        raw=path.read_bytes();actual=hashlib.sha256(raw).hexdigest()
        SOURCES[relative]={'sha256':actual,'bytes':len(raw)}
        if actual!=expected:raise ValueError('Measured source binding changed: '+relative)
    return {'status':'PASS','files':len(bindings),'method':'SHA-256 of current measured source/dist/script equals the recorded final measurement binding'}

def stamp(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))

def elapsed(start, end):
    return round((stamp(end)-stamp(start)).total_seconds(), 6) if start and end else None

def ids_in(value):
    if isinstance(value, dict):
        for key, item in value.items():
            if key == 'runId' and isinstance(item, str) and UUID.fullmatch(item): yield item
            yield from ids_in(item)
    elif isinstance(value, list):
        for item in value: yield from ids_in(item)

def group_ids(directory):
    found = set()
    if not directory.exists(): return found
    for path in directory.rglob('*'):
        if path.suffix == '.json':
            try: found.update(ids_in(source(path)))
            except (json.JSONDecodeError, UnicodeDecodeError): continue
        elif path.suffix == '.log':
            for line in path.read_text(errors='replace').splitlines():
                try: found.update(ids_in(json.loads(line)))
                except json.JSONDecodeError: continue
            if found:
                raw = path.read_bytes(); SOURCES[path.relative_to(ROOT).as_posix()] = {'sha256': hashlib.sha256(raw).hexdigest(), 'bytes': len(raw)}
    return found

def describe(values):
    numbers = sorted(value for value in values if value is not None)
    if not numbers: return {'n': 0}
    return {'n': len(numbers), 'min': numbers[0], 'median': statistics.median(numbers),
            'mean': statistics.mean(numbers), 'max': numbers[-1],
            'p95NearestRank': numbers[math.ceil(.95*len(numbers))-1], 'p95Rank': math.ceil(.95*len(numbers))}

def normalize_usage(directory, attempts):
    usage_keys=['input_tokens','output_tokens','total_tokens','thinking_tokens','cache_read_tokens']
    normalized_attempts=[]
    for attempt in attempts:
        response_usage={}; event_counts={}; step_counts={}
        response_path=directory/attempt['responsePath']
        if response_path.exists():
            if not response_path.resolve().is_relative_to(directory.resolve()): raise ValueError('Unsafe CLI response path')
            raw=response_path.read_bytes(); relative=response_path.relative_to(ROOT).as_posix()
            SOURCES[relative]={'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)}
            for line in raw.decode('utf8').splitlines():
                try: item=json.loads(line)
                except json.JSONDecodeError: continue
                event=item.get('event')
                if isinstance(event,str): event_counts[event]=event_counts.get(event,0)+1
                step=(item.get('step_update') or {}).get('step_type')
                if isinstance(step,str): step_counts[step]=step_counts.get(step,0)+1
                if item.get('event')=='result' and isinstance(item.get('result'),dict): response_usage=item['result'].get('usage') or {}
        invocation_path=response_path.parent/'invocation.json'
        invocation=source(invocation_path) if invocation_path.exists() else None
        public_invocation={key:invocation.get(key) for key in ['exitCode','timedOut','stdoutBytes','stderrBytes']} if invocation else None
        def token(value): return value if type(value) is int and value>=0 else None
        normalized={key:token(response_usage.get(key)) for key in usage_keys}
        stored=attempt.get('usage') or {}
        for key, camel in [('input_tokens','inputTokens'),('output_tokens','outputTokens')]:
            saved=token(stored.get(camel))
            if normalized[key] is not None and saved is not None and normalized[key]!=saved: raise ValueError('CLI token usage differs from parsed DemoRun metadata')
            if normalized[key] is None: normalized[key]=saved
        normalized_attempts.append({key: attempt.get(key) for key in ['attempt','startedAt','finishedAt','status','publicVerdict','requestHash','responseHash','candidateHash']}
                                   | {'elapsedWallSeconds':elapsed(attempt['startedAt'],attempt.get('finishedAt')),'usage':normalized,
                                      'storedUsage':attempt.get('usage'),'invocation':public_invocation,'responseEventCounts':event_counts,'responseStepTypeCounts':step_counts,'responseUsageSource':response_path.relative_to(ROOT).as_posix() if response_path.exists() else None})
    usage={key:sum(attempt['usage'][key] for attempt in normalized_attempts) if attempts and all(attempt['usage'][key] is not None for attempt in normalized_attempts) else None for key in usage_keys}
    usage_coverage={key:{'reportedAttempts':sum(attempt['usage'][key] is not None for attempt in normalized_attempts),'initiatedAttempts':len(attempts),
                         'observedSum':sum(attempt['usage'][key] for attempt in normalized_attempts if attempt['usage'][key] is not None) if any(attempt['usage'][key] is not None for attempt in normalized_attempts) else None} for key in usage_keys}
    return normalized_attempts, usage, usage_coverage

def load_run(path):
    run = source(path); directory = path.parent
    public_path = directory/'public-execution.json'; private_path = directory/'evaluator/execution.json'
    public = source(public_path) if public_path.exists() else None
    private = source(private_path) if private_path.exists() else None
    metadata = source(directory/'runtime.json')
    attempts = run.get('model', {}).get('attempts', [])
    normalized_attempts, usage, usage_coverage = normalize_usage(directory, attempts)
    operations = []
    for tx in run['transactions']:
        receipt = tx['receipt']; original = tx['transaction']
        operations.append({'operation': tx['command'], 'role': tx['role'], 'hash': tx['hash'], 'nonce': original['nonce'],
                           'blockNumber': int(tx['blockNumber']), 'receiptStatus': receipt['status'], 'gasUsed': int(receipt['gasUsed']),
                           'effectiveGasPriceWei': int(receipt['effectiveGasPrice']), 'sourcePath': path.relative_to(ROOT).as_posix()})
    before = run.get('balanceBefore'); after = run.get('balanceAfter')
    return {'runId': run['runId'], 'jobId': int(run['scope']['jobId']) if run.get('scope') else None,
            'templateId': run['templateId'], 'mode': run['mode'], 'scenario': run['scenario'], 'status': run['status'], 'stage': run['stage'],
            'failure': run.get('failure'), 'startedAt': run['startedAt'], 'finishedAt': run.get('finishedAt'),
            'elapsedWallSeconds': elapsed(run['startedAt'], run.get('finishedAt')),
            'publicElapsedWallSeconds': elapsed(public['startedAt'],public['finishedAt']) if public else None,
            'privateElapsedWallSeconds': elapsed(private['startedAt'],private['finishedAt']) if private else None,
            'publicTests': public.get('summary') if public else None, 'privateTests': private.get('summary') if private else None,
            'reportVerdict': run.get('verification', {}).get('verdict') if run.get('verification') else None,
            'controllerCliCalls': run['modelCalls'], 'requestedModel': run.get('model', {}).get('requestedModel'),
            'reportedModel': run.get('model', {}).get('reportedModel'), 'usage': usage if attempts else None,'usageCoverage':usage_coverage if attempts else None,
            'usageNote': 'total_tokens uses each CLI response as reported; thinking_tokens is not added again; internal provider calls/cost unknown',
            'cliAttempts': normalized_attempts,
            'cliTotalElapsedWallSeconds': sum(elapsed(attempt['startedAt'], attempt['finishedAt']) for attempt in attempts) if attempts and all(attempt.get('finishedAt') for attempt in attempts) else None,
            'operations': operations, 'transactionCount': len(operations), 'totalGasUsed': sum(item['gasUsed'] for item in operations),
            'artifacts': run['artifacts'], 'artifactReferences': len(run['artifacts']),
            'balanceBeforeBlock': run.get('balanceBeforeBlock'), 'balanceAfterBlock': run.get('balanceAfterBlock'),
            'balanceBeforeBaseUnits': before, 'balanceAfterBaseUnits': after,
            'balanceDeltaBaseUnits': {key: str(int(after[key])-int(before[key])) for key in before} if before and after else None,
            'settlement': run.get('settlement'), 'runtime': {'bootstrap':metadata['bootstrap'], 'startedWorkers':metadata['startedWorkers'], 'cancelled':metadata['cancelled']},
            'sourcePath': path.relative_to(ROOT).as_posix(), 'sourceSha256': SOURCES[path.relative_to(ROOT).as_posix()]['sha256']}

def main():
    parser=argparse.ArgumentParser(); parser.add_argument('--require-final', action='store_true'); args=parser.parse_args()
    runs=[load_run(path) for path in sorted((M4/'runtime').glob('*/evidence.json'))]
    by_id={run['runId']:run for run in runs}
    scripted=group_ids(M4/'scripted-repetitions'); live=group_ids(M4/'live-repetitions')
    scheduled_cases=[]
    for directory in ['scripted-repetitions','live-repetitions']:
        summary_path=M4/directory/'summary.json'
        if summary_path.exists():
            for case in source(summary_path).get('cases',[]):
                scheduled_cases.append({key:case.get(key) for key in ['number','templateId','mode','startedAt','finishedAt','commandSeconds','exitCode','runId','jobId','status','stage','modelCalls','failure','passed','log']}
                                       | {'summarySourcePath':summary_path.relative_to(ROOT).as_posix()})
                if case.get('runId') in by_id:
                    run=by_id[case['runId']]
                    if case.get('sourceSha256') and case['sourceSha256']!=run['sourceSha256']: raise ValueError('Frozen repetition source changed; preserve and select its original snapshot before aggregating: '+run['sourcePath'])
                    run['commandElapsedWallSeconds']=case.get('commandSeconds')
                    run['commandStartedAt']=case.get('startedAt');run['commandFinishedAt']=case.get('finishedAt')
                    run['commandSourcePath']=summary_path.relative_to(ROOT).as_posix()
    observations={}
    paths={'recovery':'recovery-final/recovery-summary.json','pressure':'pressure/summary.json','runtimeControlInitial':'runtime-control-final/control-summary.json','runtimeControl':'runtime-control-concurrent-final/control-summary.json',
           'indexer':'indexer/summary.json','httpFunctionalInitial':'http/summary.json','httpFunctional':'http-controls-final/summary.json','mcpRepair':'mcp-integration-repair/repair-result.json',
           'mcpFirstFailure':'mcp-integration-repair/first-failure-evidence.json','httpPerformanceInitial':'performance/summary.json','httpPerformance':'performance-final/summary.json',
           'storageRecovery':'storage-recovery-final/summary.json','fundAttribution':'fund-attribution/summary.json'}
    for label, relative in paths.items():
        path=M4/relative
        if path.exists(): observations[label]={'sourcePath':path.relative_to(ROOT).as_posix(),'data':source(path)}
    for label in ['httpPerformanceInitial','httpPerformance']:
        if label in observations:
            observations[label]['rawAudit']=audit_http(observations[label]['data'],(ROOT/observations[label]['sourcePath']).parent)
            if label=='httpPerformance':observations[label]['sourceBindingAudit']=audit_measurement_source_bindings(observations[label]['data'])
    observations['currentAcceptance']={'sourcePath':'docs/ACCEPTANCE_STATUS.json','data':source(ROOT/'docs/ACCEPTANCE_STATUS.json')}
    for label, directory, pattern in [('platformExit',M4/'platform-exit','*/summary.json'),('browser',M4/'browser','*/browser-report.json')]:
        candidates=sorted(directory.glob(pattern)) if directory.exists() else []
        if candidates: observations[label]={'sourcePath':candidates[-1].relative_to(ROOT).as_posix(),'data':source(candidates[-1])}
    relay_paths=sorted(M4.glob('relay-refund-*/summary.json'))
    observations['relayRefundAttempts']=[{'sourcePath':path.relative_to(ROOT).as_posix(),'data':source(path)} for path in relay_paths]
    if relay_paths: observations['relayRefund']={'sourcePath':relay_paths[-1].relative_to(ROOT).as_posix(),'data':source(relay_paths[-1])}
    observations['moduleChecks']=archived_module_checks()
    groups=[]
    definitions=[('scripted-all',scripted,'scripted',None,10),('scripted-dedupe',scripted,'scripted','dedupe-stable-v1',5),
                 ('scripted-merge',scripted,'scripted','merge-intervals-v1',5),('live-dedupe',live,'live','dedupe-stable-v1',10),('live-merge',live,'live','merge-intervals-v1',10)]
    for label, ids, mode, template, expected in definitions:
        selected=[by_id[id] for id in ids if id in by_id and by_id[id]['mode']==mode and (template is None or by_id[id]['templateId']==template)]
        selected.sort(key=lambda run:run['startedAt'])
        finished=[run for run in selected if run['finishedAt']]
        success=[run for run in finished if run['status']=='PASS' and run['reportVerdict']=='pass']
        cases=[case for case in scheduled_cases if case['mode']==mode and (template is None or case['templateId']==template)]
        missing_run_failures=[case for case in cases if case['runId'] not in by_id and case['exitCode']!=0]
        failure_ids={run['runId'] for run in finished if run['status']=='FAIL' or run['reportVerdict']=='fail'} | {case['runId'] for case in cases if case['runId'] in by_id and (case['exitCode']!=0 or not case['passed'])}
        finished_count=len(cases) if cases else len(finished); observed_count=max(len(cases),len(selected))
        groups.append({'name':label,'mode':mode,'templateId':template,'plannedN':expected,'observedN':observed_count,'finishedN':finished_count,
                       'successN':len(success),'failureN':len(failure_ids)+len(missing_run_failures),'missingRunFailures':missing_run_failures,
                       'inProgressN':observed_count-finished_count,'runIds':[run['runId'] for run in selected],
                       'allFinishedWallSeconds':describe([run['elapsedWallSeconds'] for run in finished]),
                       'successfulWallSeconds':describe([run['elapsedWallSeconds'] for run in success]),
                       'commandWallSeconds':describe([case['commandSeconds'] for case in cases]) if cases else describe([run.get('commandElapsedWallSeconds') for run in finished]),
                       'publicWallSeconds':describe([run['publicElapsedWallSeconds'] for run in finished]),
                       'privateWallSeconds':describe([run['privateElapsedWallSeconds'] for run in finished]),
                       'cliWallSeconds':describe([run['cliTotalElapsedWallSeconds'] for run in finished]),
                       'controllerCliCalls':sum(run['controllerCliCalls'] for run in selected),
                       'usageTotals':{key:sum(run['usage'][key] for run in selected) if selected and all(run.get('usage') and run['usage'][key] is not None for run in selected) else None for key in ['input_tokens','output_tokens','total_tokens','thinking_tokens','cache_read_tokens']},
                       'usageCoverage':{key:{'reportedRuns':sum(bool(run.get('usage')) and run['usage'][key] is not None for run in selected),'observedRuns':len(selected),'observedSubtotal':sum(run['usage'][key] for run in selected if run.get('usage') and run['usage'][key] is not None) if any(run.get('usage') and run['usage'][key] is not None for run in selected) else None} for key in ['input_tokens','output_tokens','total_tokens','thinking_tokens','cache_read_tokens']},
                       'totalGasUsed':sum(run['totalGasUsed'] for run in selected)})
    complete=all(group['observedN']==group['plannedN'] and group['finishedN']==group['plannedN'] for group in groups)
    if args.require_final and not complete: raise ValueError('Repeat archive not complete; refusing a final statistics file')
    all_terminal=all(run['finishedAt'] is not None and run['status'] in ['PASS','FAIL'] for run in runs)
    measurement_complete=complete and all_terminal and all(label in observations for label in ['httpPerformance','httpFunctional','runtimeControl'])
    if args.require_final and not measurement_complete:raise ValueError('Final measurement/control archive incomplete; refusing a final statistics file')
    output={'schemaVersion':'agentbounty.thesis-prototype-experiment-data.v1','generatedAtUtc':datetime.now(timezone.utc).isoformat(),
            'repeatDataComplete':complete,'measurementDataComplete':measurement_complete,'allRecordedRunsTerminal':all_terminal,'openRunIds':[run['runId'] for run in runs if run['finishedAt'] is None or run['status'] not in ['PASS','FAIL']],'environment':source(M4/'baseline/deployment.json'), 'observations':observations,
            'runs':runs,'repeatGroups':groups,'scheduledCaseRecords':scheduled_cases,'sources':SOURCES,
            'statisticsPolicy':{'p95':'nearest rank ceil(0.95*n), including finished failures in allFinishedWallSeconds',
              'repeatedGroups':'only dedicated repetition archives; smoke, recovery, MCP, browser and cancellation runs are excluded',
              'smallSamples':'10-repeat P95 is the maximum; these local template results do not establish model benchmark or production capacity',
              'clock':'run/CLI/executor actual UTC wall-clock fields; never derive execution latency from block.timestamp',
              'firstFailures':'mcp first-failure snapshot is retained separately from same-hash recovered run; failed repeat outputs remain in their dedicated archives'}}
    OUT.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'output':str(OUT),'runs':len(runs),'repeatDataComplete':complete,'groups':[{key:group[key] for key in ['name','observedN','finishedN','successN','failureN']} for group in groups]},ensure_ascii=False))
if __name__=='__main__': main()
