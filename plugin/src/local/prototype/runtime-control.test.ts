import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { withRuntimeControl } from './runtime.js';

test('per-run control serializes concurrent launch/cancel metadata actions and releases after errors', async () => {
  const runId = randomUUID(); let active = 0; let maxActive = 0; const order: string[] = [];
  let releaseFirst!: () => void; const held = new Promise<void>(resolve => { releaseFirst = resolve; });
  let entered!: () => void; const started = new Promise<void>(resolve => { entered = resolve; });
  const first = withRuntimeControl(runId, async () => { active++; maxActive = Math.max(maxActive, active); order.push('first'); entered(); await held; active--; });
  await started;
  const second = withRuntimeControl(runId, async () => { active++; maxActive = Math.max(maxActive, active); order.push('second'); active--; });
  releaseFirst(); await Promise.all([first, second]);
  assert.equal(maxActive, 1); assert.deepEqual(order, ['first', 'second']);
  await assert.rejects(withRuntimeControl(runId, async () => { throw new Error('intentional test failure'); }), /intentional test failure/);
  assert.equal(await withRuntimeControl(runId, async () => 'released'), 'released');
});
