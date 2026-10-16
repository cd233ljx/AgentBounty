import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keccak256, toHex } from 'viem';
import { rawFixtureCid } from './demo.js';
import {
  deliverySchema, logicalPathSchema, reportSchema, runSchema, taskSchema, type StoredArtifact,
} from './demo-schema.js';
import { KuboStorage, readArchivedArtifact, validateKuboUrl, verifyArtifact } from './storage.js';

const payload = Buffer.from('def solve(payload):\n    return payload\n');
const hash = `0x${'11'.repeat(32)}`;
const now = '2026-10-10T00:00:00.000Z';
const scope = {
  environmentId: '00000000-0000-4000-8000-000000000001', chainId: 31337,
  escrowAddress: '0x0000000000000000000000000000000000000001', jobId: '1',
};
const summary = { total: 1, passed: 1, failed: 0, timedOut: 0 };
function reference(bytes = payload): StoredArtifact {
  const cid = rawFixtureCid(bytes);
  return {
    kind: 'candidate', cid, contentHash: keccak256(bytes), cidCommitment: keccak256(toHex(cid)),
    hashAlgorithm: 'keccak256', byteLength: bytes.byteLength, mediaType: 'text/x-python', logicalPath: 'src/solution.py',
  };
}
function task() {
  return {
    schemaVersion: 'agentbounty.task.v1', taskType: 'python-function-repair', title: '受控修复', description: '演练',
    templateId: 'dedupe-stable-v1', templateVersion: '1.0.0', client: scope.escrowAddress,
    evaluator: '0x0000000000000000000000000000000000000002', inputArtifacts: [reference(), reference()],
    allowedPaths: ['src/solution.py'], runtimeImageDigest: 'python@sha256:' + '11'.repeat(32),
    evaluationPolicy: { version: '1.0.0', policyHash: hash, casesHash: hash, comparison: 'strict-json',
      interface: 'solve(payload)', resourceLimits: { network: 'none' } },
    capabilitiesRequired: ['python'], createdAt: now,
  };
}
function delivery() {
  return {
    schemaVersion: 'agentbounty.delivery.v1', scope, taskManifestCid: reference().cid,
    provider: scope.escrowAddress, runId: scope.environmentId, mode: 'scripted', files: [reference()],
    publicTestSummary: { ...summary, durationMs: 1 },
    agentMetadata: { controllerVersion: 'scripted-demo.v1', modelLabel: 'scripted; no model', attempts: 1, modelCalls: 0 },
    createdAt: now,
  };
}
function report() {
  return {
    schemaVersion: 'agentbounty.verification.v1', scope, evaluator: scope.escrowAddress,
    taskManifestCid: reference().cid, deliveryManifestCid: reference().cid, deliveryCommitment: reference().cidCommitment,
    evaluationPolicyHash: hash, runtimeImageDigest: 'python@sha256:' + '11'.repeat(32), verifierVersion: 'container-json.v1',
    verdict: 'pass', summary, cases: [{ caseId: 'case-1', result: 'pass', durationMs: 1,
      observedOutputHash: hash, expectedOutputHash: hash }], startedAt: now, finishedAt: now,
  };
}
function run() {
  return {
    schemaVersion: 'agentbounty.scripted-run.v1', runId: scope.environmentId, scope, templateId: 'dedupe-stable-v1',
    mode: 'scripted', modelCalls: 0, scenario: 'success', title: '演练', status: 'IN_PROGRESS', stage: 'Preparing',
    startedAt: now, logs: [], artifacts: [], transactions: [], source: { initial: '', candidate: '' },
    publicTests: null, verification: null, balanceBefore: null, balanceBeforeBlock: null,
    balanceAfter: null, balanceAfterBlock: null, settlement: null,
  };
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}
async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
type Handler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>;
async function withServer(handler: Handler, check: (url: string) => Promise<void>): Promise<void> {
  const server = createServer((request, response) => {
    Promise.resolve(handler(request, response)).catch(error => {
      response.writeHead(500, { 'content-type': 'text/plain' });
      response.end(error instanceof Error ? error.message : String(error));
    });
  });
  const url = await listen(server);
  try { await check(url); } finally { await close(server); }
}
async function withArchive(check: (path: string) => Promise<void>): Promise<void> {
  const path = await mkdtemp(join(tmpdir(), 'agentbounty-storage-test-'));
  try { await check(path); } finally { await rm(path, { recursive: true }); }
}
async function requestBytes(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

test('artifact verification binds exact bytes to CID, content hash, commitment and size', () => {
  const ref = reference();
  assert.deepEqual(verifyArtifact(payload, ref), ref);
  const substitutions = {
    cid: rawFixtureCid(Buffer.from('substituted content')),
    contentHash: hash,
    cidCommitment: hash,
    byteLength: ref.byteLength + 1,
  };
  for (const [field, value] of Object.entries(substitutions)) {
    assert.throws(() => verifyArtifact(payload, { ...ref, [field]: value }), /mismatch/, field);
  }
  const altered = Buffer.from(payload);
  altered[0] ^= 1;
  assert.throws(() => verifyArtifact(altered, ref), /mismatch/);
  assert.throws(() => verifyArtifact(payload, { ...ref, hashAlgorithm: 'sha256' }));
});

test('logical paths reject traversal, absolute paths, ambiguous separators and unsafe characters', () => {
  for (const path of ['src/solution.py', 'public-tests/cases_v1.json']) assert.equal(logicalPathSchema.parse(path), path);
  for (const path of ['', '/', '/src/solution.py', '../solution.py', 'src/../solution.py', './src/solution.py',
    'src/./solution.py', 'src//solution.py', 'src/solution.py/', 'src\\solution.py', 'C:/solution.py',
    'src/%2e%2e/solution.py', 'src/solution.py\0', 'a'.repeat(121)]) {
    assert.throws(() => logicalPathSchema.parse(path), JSON.stringify(path));
    assert.throws(() => verifyArtifact(payload, { ...reference(), logicalPath: path }));
  }
});

test('task, delivery, report and run contracts reject unknown versions and inconsistent mode claims', () => {
  const examples = [
    { schema: taskSchema, value: task() }, { schema: deliverySchema, value: delivery() },
    { schema: reportSchema, value: report() }, { schema: runSchema, value: run() },
  ];
  for (const { schema, value } of examples) {
    assert.equal(schema.parse(value).schemaVersion, value.schemaVersion);
    assert.throws(() => schema.parse({ ...value, schemaVersion: 'agentbounty.unknown.v99' }));
  }
  assert.throws(() => taskSchema.parse({ ...task(), templateVersion: '2.0.0' }));
  assert.throws(() => taskSchema.parse({ ...task(), evaluationPolicy: { ...task().evaluationPolicy, version: '2.0.0' } }));
  assert.throws(() => taskSchema.parse({ ...task(), allowedPaths: ['tests/test_solution.py'] }));
  assert.throws(() => deliverySchema.parse({ ...delivery(), mode: 'live' }));
  assert.throws(() => runSchema.parse({ ...run(), mode: 'live' }));
  assert.throws(() => runSchema.parse({ ...run(), modelCalls: 1 }));
});

function liveModel() {
  return { provider: 'agy-cli', label: 'agy / requested-model', requestedModel: 'requested-model', reportedModel: null,
    invocationSemantics: 'cli-generations', binarySha256: 'sha256:' + '11'.repeat(32), attempts: [] };
}
function generationAttempt() {
  return { attempt: 1, startedAt: now, finishedAt: now, status: 'pass',
    requestPath: 'provider/attempts/1/request.txt', responsePath: 'provider/attempts/1/response.ndjson',
    requestHash: 'sha256:' + '11'.repeat(32), responseHash: 'sha256:' + '22'.repeat(32),
    candidatePath: 'provider/attempts/1/solution.py', candidateHash: 'sha256:' + '33'.repeat(32),
    publicReportPath: 'provider/attempts/1/public-execution.json', publicVerdict: 'pass', usage: null };
}

test('live run contract preserves every CLI attempt and prevents scripted relabeling', () => {
  const preparing = { ...run(), mode: 'live', model: liveModel() };
  assert.equal(runSchema.parse(preparing).modelCalls, 0);
  assert.throws(() => runSchema.parse({ ...preparing, status: 'PASS' }));
  const generated = { ...preparing, modelCalls: 1, model: { ...liveModel(), attempts: [generationAttempt()] } };
  assert.equal(runSchema.parse(generated).modelCalls, 1);
  assert.throws(() => runSchema.parse({ ...generated, modelCalls: 0 }));
  assert.throws(() => runSchema.parse({ ...generated, mode: 'scripted' }));
  assert.throws(() => runSchema.parse({ ...run(), model: liveModel() }));
  assert.throws(() => runSchema.parse({ ...generated, model: { ...liveModel(), provider: 'preset', attempts: [generationAttempt()] } }));
  assert.throws(() => runSchema.parse({ ...generated, model: { ...liveModel(), invocationSemantics: 'internal-model-requests', attempts: [generationAttempt()] } }));
  assert.throws(() => runSchema.parse({ ...generated, model: { ...liveModel(), attempts: [{ ...generationAttempt(), requestPath: '../request.txt' }] } }));
  assert.throws(() => runSchema.parse({ ...generated, model: { ...liveModel(), attempts: [{ ...generationAttempt(), attempt: 2 }] } }));
  assert.throws(() => runSchema.parse({ ...generated, modelCalls: 4 }));
});

test('live delivery requires matching agy controller and nonzero generation attempts', () => {
  const live = { ...delivery(), mode: 'live', agentMetadata: { controllerVersion: 'agy-cli.v1', modelLabel: 'agy / requested-model', attempts: 1, modelCalls: 1 } };
  assert.equal(deliverySchema.parse(live).mode, 'live');
  for (const agentMetadata of [
    { ...live.agentMetadata, modelCalls: 0 }, { ...live.agentMetadata, controllerVersion: 'scripted-demo.v1' },
    { ...live.agentMetadata, attempts: 2 }, { ...live.agentMetadata, modelLabel: 'scripted; no model' },
    { ...live.agentMetadata, attempts: 4, modelCalls: 4 }, { ...live.agentMetadata, modelLabel: '' },
  ]) assert.throws(() => deliverySchema.parse({ ...live, agentMetadata }));
  assert.throws(() => deliverySchema.parse({ ...live, mode: 'scripted' }));
});

test('Kubo configuration accepts only credential-free HTTP 127.0.0.1 endpoints', () => {
  assert.equal(validateKuboUrl('http://127.0.0.1:5001').hostname, '127.0.0.1');
  for (const url of ['https://127.0.0.1:5001', 'http://localhost:5001', 'http://[::1]:5001',
    'http://127.0.0.1.example:5001', 'http://user:pass@127.0.0.1:5001',
    'http://127.0.0.1:5001/api/v0/', 'http://127.0.0.1:5001?x=1', 'http://127.0.0.1:5001#fragment']) {
    assert.throws(() => new KuboStorage(url), url);
  }
});

test('Kubo put uses the frozen import parameters and independently retrieves exact bytes', async () => {
  const requests: { method: string | undefined; path: string; query: Record<string, string>; body: Buffer; type: string }[] = [];
  await withArchive(async archive => withServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    requests.push({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams),
      body: await requestBytes(request), type: request.headers['content-type'] ?? '' });
    if (url.pathname === '/api/v0/add') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ Hash: reference().cid }) + '\n');
    } else if (url.pathname === '/api/v0/cat') response.end(payload);
    else { response.writeHead(404); response.end(); }
  }, async url => {
    const storage = new KuboStorage(url);
    const ref = await storage.put(payload, 'candidate', 'src/solution.py', 'text/x-python', archive);
    assert.deepEqual(ref, reference());
    assert.deepEqual(await storage.get(ref), payload);
    assert.deepEqual(await readFile(join(archive, 'artifacts', ref.cid)), payload);
    assert.deepEqual(await readArchivedArtifact(archive, ref), payload);
    assert.equal(requests.length, 3);
    assert.deepEqual(requests.map(request => [request.method, request.path]), [
      ['POST', '/api/v0/add'], ['POST', '/api/v0/cat'], ['POST', '/api/v0/cat'],
    ]);
    assert.deepEqual(requests[0].query, {
      'cid-version': '1', hash: 'sha2-256', 'raw-leaves': 'true', chunker: 'size-262144',
      'wrap-with-directory': 'false', pin: 'true',
    });
    assert.match(requests[0].type, /^multipart\/form-data; boundary=/);
    assert.match(requests[0].body.toString('utf8'), /name="file"; filename="artifact"/);
    const boundary = requests[0].type.split('boundary=')[1];
    const body = requests[0].body;
    const start = body.indexOf(Buffer.from('\r\n\r\n')) + 4;
    const end = body.indexOf(Buffer.from(`\r\n--${boundary}--`), start);
    assert(start >= 4 && end > start);
    assert.deepEqual(body.subarray(start, end), payload);
    for (const request of requests.slice(1)) {
      assert.deepEqual(request.query, { arg: ref.cid });
      assert.equal(request.body.length, 0);
    }
  }));
});

test('Kubo refuses redirect responses without requesting the redirect target', async () => {
  let redirectsFollowed = 0;
  await withServer((request, response) => {
    if (request.url === '/redirect-target') { redirectsFollowed++; response.end(payload); }
    else { response.writeHead(302, { location: '/redirect-target' }); response.end(); }
  }, async url => {
    await assert.rejects(new KuboStorage(url).get(reference()));
    assert.equal(redirectsFollowed, 0);
    await withArchive(async archive => {
      await assert.rejects(new KuboStorage(url).put(payload, 'candidate', 'src/solution.py', 'text/x-python', archive));
      assert.equal(redirectsFollowed, 0);
    });
  });
});

test('Kubo upload CID substitution and retrieved content tampering stop packaging', async () => {
  await withArchive(async archive => {
    let catRequests = 0;
    await withServer((request, response) => {
      if (request.url?.startsWith('/api/v0/add')) {
        response.end(JSON.stringify({ Hash: rawFixtureCid(Buffer.from('wrong upload response')) }));
      } else { catRequests++; response.end(payload); }
    }, async url => {
      await assert.rejects(new KuboStorage(url).put(payload, 'candidate', 'src/solution.py', 'text/x-python', archive), /mismatch/);
      assert.equal(catRequests, 0);
    });
    await withServer((request, response) => {
      if (request.url?.startsWith('/api/v0/add')) response.end(JSON.stringify({ Hash: reference().cid }));
      else response.end(Buffer.from('tampered retrieval'));
    }, async url => {
      const storage = new KuboStorage(url);
      await assert.rejects(storage.get(reference()), /mismatch/);
      await assert.rejects(storage.put(payload, 'candidate', 'src/solution.py', 'text/x-python', archive), /mismatch/);
    });
  });
});

test('Kubo rejects empty or oversized uploads before any request and limits streamed downloads', async () => {
  let requests = 0;
  await withServer((_request, response) => {
    requests++;
    response.write(Buffer.alloc(131072));
    response.end(Buffer.alloc(131072));
  }, async url => {
    const storage = new KuboStorage(url);
    await withArchive(async archive => {
      for (const bytes of [Buffer.alloc(0), Buffer.alloc(262144)]) {
        await assert.rejects(storage.put(bytes, 'candidate', 'src/solution.py', 'text/x-python', archive), /smaller than 256 KiB/);
      }
      assert.equal(requests, 0);
    });
    await assert.rejects(storage.get(reference()), /response exceeds artifact size limit/);
    assert.equal(requests, 1);
  });
});

test('archived recovery refuses changed bytes and symbolic links', async () => {
  await withArchive(async archive => withServer((request, response) => {
    response.end(request.url?.startsWith('/api/v0/add') ? JSON.stringify({ Hash: reference().cid }) : payload);
  }, async url => {
    const ref = await new KuboStorage(url).put(payload, 'candidate', 'src/solution.py', 'text/x-python', archive);
    const archived = join(archive, 'artifacts', ref.cid);
    await writeFile(archived, Buffer.from('tampered local backup'));
    await assert.rejects(readArchivedArtifact(archive, ref), /mismatch/);
    await rm(archived);
    const external = join(archive, 'external.py');
    await writeFile(external, payload);
    await symlink(external, archived);
    await assert.rejects(readArchivedArtifact(archive, ref), /Unsafe archive file/);
  }));
});
