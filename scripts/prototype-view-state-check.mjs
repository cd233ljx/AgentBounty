import test from 'node:test';
import assert from 'node:assert/strict';
import { runControlState } from '../frontend/src/lib/prototype-view-state.ts';

test('completed chain job permits only original Fault verification after worker exits', () => {
  const state = runControlState('Completed', { status: 'FAIL', stage: 'Fault', workerActive: false });
  assert.equal(state.reverify, true); assert.equal(state.recoverable, true);
  assert.equal(state.canStart, false); assert.equal(state.running, false);
});
test('completed Fault while worker is active cannot be resumed or recreated', () => {
  const state = runControlState('Completed', { status: 'FAIL', stage: 'Fault', workerActive: true });
  assert.equal(state.recoverable, false); assert.equal(state.canStart, false);
});
test('cancel request cannot expose resume while original process is exiting', () => {
  const state = runControlState('Funded', { status: 'IN_PROGRESS', stage: 'Cancelled', cancelled: true, workerActive: true });
  assert.equal(state.stopping, true); assert.equal(state.recoverable, false); assert.equal(state.canStart, false);
});
test('cancelled original run is resumable only after actual worker exit', () => {
  const state = runControlState('Funded', { status: 'IN_PROGRESS', stage: 'Cancelled', cancelled: true, workerActive: false });
  assert.equal(state.recoverable, true); assert.equal(state.stopping, false); assert.equal(state.canStart, false);
});
test('successful completed and actually rejected terminal runs expose no new execution', () => {
  for (const jobStatus of ['Completed', 'Rejected', 'Expired']) {
    const state = runControlState(jobStatus, { status: jobStatus === 'Completed' ? 'PASS' : 'FAIL', stage: jobStatus, workerActive: false });
    assert.equal(state.recoverable, false); assert.equal(state.canStart, false);
  }
});
test('unknown worker activity does not authorize Fault recovery', () => {
  assert.equal(runControlState('Completed', { status: 'FAIL', stage: 'Fault' }).recoverable, false);
});
test('an existing Funded Fault cannot expose a fresh start when control fields are missing', () => {
  const state = runControlState('Funded', { status: 'FAIL', stage: 'Fault' });
  assert.equal(state.recoverable, false); assert.equal(state.canStart, false);
});
