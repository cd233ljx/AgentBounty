import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { boundedBody, errorResponse, publicRun, TEMPLATE_SUMMARIES } from './server.js';
import { PrototypeError } from './types.js';

test('HTTP public run keeps navigation/recovery metadata and strips private journal and model invocation files', () => {
  const result = publicRun({ runId: 'run', mode: 'interactive', source: { candidate: 'sensitive solution' }, scope: { jobId: '7' }, cancelled: true, workerActive: false,
    failure: '/private/credentials/token: sensitive diagnostics', rawResponse: 'private response', workerPid: 123,
    journal: [{ key: 'submit', role: 'provider', state: 'confirmed', hash: '0x123', nonce: 7, recovered: true,
      prepared: { rawTransaction: 'signed transaction' }, call: { privateKey: 'secret' } }],
    transactions: [{ role: 'provider', command: 'submit', hash: '0x123', blockNumber: 17n, status: 'success', transaction: { raw: 'private' } }],
    logs: [{ at: 'now', phase: 'Fault', message: '/private/path sensitive failure' }],
    model: { provider: 'agy-cli', label: 'configured model', requestedModel: 'configured', reportedModel: null,
      invocationSemantics: 'cli-generations', binarySha256: 'internal', credentials: 'secret',
      attempts: [{ attempt: 1, status: 'pass', responsePath: 'provider/private-response.ndjson', requestPath: 'provider/private-request.txt', usage: null }] } });
  assert.deepEqual(result.scope, { jobId: '7' }); assert.equal(result.cancelled, true); assert.equal(result.workerActive, false);
  const text = JSON.stringify(result); for (const forbidden of ['sensitive', '/private/', 'privateKey', 'credentials', 'rawTransaction', 'responsePath', 'requestPath', 'workerPid', 'rawResponse', 'binarySha256']) assert(!text.includes(forbidden), forbidden);
  assert.equal((result.transactions as Record<string, unknown>[])[0].blockNumber, '17');
  assert.equal((result.journal as Record<string, unknown>[])[0].nonce, 7);
});
test('HTTP errors disclose structured safe errors without original exception paths or schema values', () => {
  const expected = errorResponse(new PrototypeError('FORBIDDEN', '角色不允许此操作。', 403), 'request-001');
  assert.equal(expected.status, 403); assert.deepEqual(expected.body, { error: { code: 'FORBIDDEN', message: '角色不允许此操作。', retryable: false, requestId: 'request-001' } });
  const unsafe = errorResponse(new Error('secret token in /private/config'), 'request-002'); assert.equal(unsafe.status, 503); assert(!JSON.stringify(unsafe).includes('secret'));
  const bad = z.object({ field: z.number() }).safeParse({ field: 'sensitive' }); assert(!bad.success);
  assert.equal(errorResponse(bad.error).status, 400); assert(!JSON.stringify(errorResponse(bad.error)).includes('sensitive'));
  assert.equal(errorResponse(new SyntaxError('private malformed body')).status, 400);
});
test('bounded storage response checks stream bytes and rejects oversized or empty bodies', async () => {
  const bytes = Buffer.from('hello'); assert.deepEqual(await boundedBody(new Response(bytes), 5), bytes);
  await assert.rejects(boundedBody(new Response(bytes), 4), (error: unknown) => error instanceof PrototypeError && error.status === 413);
  await assert.rejects(boundedBody(new Response(null), 5), (error: unknown) => error instanceof PrototypeError && error.code === 'STORAGE_UNAVAILABLE');
  const chunks = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([1, 2])); controller.enqueue(new Uint8Array([3, 4])); controller.close(); } });
  await assert.rejects(boundedBody(new Response(chunks), 3), (error: unknown) => error instanceof PrototypeError && error.status === 413);
});
test('template catalog describes only actual frozen templates', () => {
  assert.deepEqual(TEMPLATE_SUMMARIES.map(item => item.id), ['dedupe-stable-v1', 'merge-intervals-v1']);
  for (const template of TEMPLATE_SUMMARIES) assert(template.publicCaseCount === 4 && template.expirySeconds === 3600);
});
