import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeEventTopics, encodeAbiParameters, type Abi, type Address, type Hash, type Hex } from 'viem';
import { PROJECT_ROOT } from './manifest.js';
import { verifyJobFundAttribution, type FundReceipt } from './verify-scripted.js';

const address = (n: number) => ('0x' + n.toString(16).padStart(40, '0')) as Address;
const hash = (n: number) => ('0x' + n.toString(16).padStart(64, '0')) as Hash;
const [client, provider, evaluator, treasury, escrow, token] = [1, 2, 3, 4, 5, 6].map(address);
const abis = {
  escrow: JSON.parse(await readFile(join(PROJECT_ROOT, 'packages/shared/abi/AgenticJobEscrow.json'), 'utf8')) as Abi,
  token: JSON.parse(await readFile(join(PROJECT_ROOT, 'packages/shared/abi/MockBounty.json'), 'utf8')) as Abi,
};
function log(abi: Abi, source: Address, name: string, indexed: Record<string, unknown>, types: string[], values: unknown[], logIndex: number): FundReceipt['logs'][number] {
  return { address: source, topics: encodeEventTopics({ abi, eventName: name, args: indexed }) as Hex[],
    data: encodeAbiParameters(types.map(type => ({ type })), values), logIndex };
}
const transfer = (from: Address, to: Address, value: bigint, index = 0) => log(abis.token, token, 'Transfer', { from, to }, ['uint256'], [value], index);
const funded = (id = 1n, amount = 100000000n) => log(abis.escrow, escrow, 'JobFunded', { jobId: id }, ['uint256'], [amount], 1);
const completed = (providerPayout = 90000000n, evaluatorFee = 5000000n, platformFee = 5000000n) =>
  log(abis.escrow, escrow, 'JobCompleted', { jobId: 1n }, ['uint256', 'uint256', 'uint256'], [providerPayout, evaluatorFee, platformFee], 3);
const rejected = (by = evaluator) => log(abis.escrow, escrow, 'JobRejected', { jobId: 1n, rejectedBy: by }, ['bytes32'], [hash(100)], 1);
function fixture(command: 'complete' | 'reject' = 'complete'): Parameters<typeof verifyJobFundAttribution>[0] {
  return { jobId: 1n, job: { client, provider, evaluator, budget: 100000000n }, escrowAddress: escrow, tokenAddress: token,
    treasuryAddress: treasury, platformFeeBP: 500, evaluatorFeeBP: 500, abis,
    funding: { transactionHash: hash(1), status: 'success', blockNumber: 10n, logs: [transfer(client, escrow, 100000000n), funded()] },
    settlement: { transactionHash: hash(2), status: 'success', blockNumber: 20n, logs: command === 'complete'
      ? [transfer(escrow, treasury, 5000000n), transfer(escrow, evaluator, 5000000n, 1), transfer(escrow, provider, 90000000n, 2), completed()]
      : [transfer(escrow, client, 100000000n), rejected()] }, command,
    before: { client: '1000000000', provider: '0', evaluator: '0', treasury: '0', escrow: '0' },
    after: command === 'complete' ? { client: '900000000', provider: '90000000', evaluator: '5000000', treasury: '5000000', escrow: '0' }
      : { client: '1000000000', provider: '0', evaluator: '0', treasury: '0', escrow: '0' } };
}
const payout = { client: '-100000000', provider: '90000000', evaluator: '5000000', treasury: '5000000', escrow: '0' };
const zero = { client: '0', provider: '0', evaluator: '0', treasury: '0', escrow: '0' };

test('one job is attributed to its actual token transfers and clears only its own liability', () => {
  const result = verifyJobFundAttribution(fixture());
  assert.deepEqual(result.jobAttributedDelta, payout); assert.deepEqual(result.windowDelta, payout);
  assert.deepEqual(result.otherActivityDelta, zero); assert.equal(result.windowContainsOtherActivity, false);
  assert.deepEqual(result.escrowLiability, { fundedBaseUnits: '100000000', releasedBaseUnits: '100000000', remainingBaseUnits: '0' });
  assert.equal(result.transfers.length, 4); assert.equal(result.fundTransactionHash, hash(1));
});
test('another funded job stays in the real balance window without invalidating this settlement', () => {
  const input = fixture(); input.after.client = '800000000'; input.after.escrow = '100000000';
  const beforeCopy = structuredClone(input.before); const afterCopy = structuredClone(input.after);
  const result = verifyJobFundAttribution(input);
  assert.deepEqual(result.jobAttributedDelta, payout);
  assert.deepEqual(result.otherActivityDelta, { client: '-100000000', provider: '0', evaluator: '0', treasury: '0', escrow: '100000000' });
  assert.equal(result.windowDelta.escrow, '100000000'); assert.equal(result.windowContainsOtherActivity, true);
  assert.deepEqual(input.before, beforeCopy); assert.deepEqual(input.after, afterCopy);
});
test('other completed jobs in the window do not become this job provider or evaluator income', () => {
  const input = fixture(); input.after = { client: '800000000', provider: '180000000', evaluator: '10000000', treasury: '10000000', escrow: '0' };
  const result = verifyJobFundAttribution(input);
  assert.deepEqual(result.jobAttributedDelta, payout); assert.equal(result.windowDelta.provider, '180000000');
  assert.equal(result.otherActivityDelta.provider, '90000000'); assert.equal(result.windowContainsOtherActivity, true);
});
test('funded rejection attributes a full refund even when another job pays out in the same window', () => {
  const input = fixture('reject'); input.after = fixture().after;
  const result = verifyJobFundAttribution(input);
  assert.deepEqual(result.jobAttributedDelta, zero); assert.deepEqual(result.otherActivityDelta, payout);
  assert.equal(result.transfers.at(-1)?.phase, 'reject'); assert.equal(result.transfers.at(-1)?.to.toLowerCase(), client.toLowerCase());
});
test('job scope, actual token address, transfer recipients and quantities are required', () => {
  for (const mutate of [
    (input: ReturnType<typeof fixture>) => { input.funding.logs = [transfer(client, escrow, 100000000n), funded(2n)]; },
    (input: ReturnType<typeof fixture>) => { input.tokenAddress = address(9); },
    (input: ReturnType<typeof fixture>) => { input.settlement.logs = [transfer(escrow, treasury, 5000000n), transfer(escrow, evaluator, 5000000n), transfer(escrow, client, 90000000n), completed()]; },
    (input: ReturnType<typeof fixture>) => { input.settlement.logs = [transfer(escrow, treasury, 5000000n), transfer(escrow, evaluator, 5000000n), transfer(escrow, provider, 89999999n), completed()]; },
    (input: ReturnType<typeof fixture>) => { input.funding.logs = [transfer(client, escrow, 100000000n), funded(1n, 99999999n)]; },
    (input: ReturnType<typeof fixture>) => { input.settlement.logs = [...input.settlement.logs, transfer(escrow, client, 1n, 4)]; },
    (input: ReturnType<typeof fixture>) => { input.settlement.status = 'reverted'; },
  ]) { const input = fixture(); mutate(input); assert.throws(() => verifyJobFundAttribution(input)); }
  const rejection = fixture('reject'); rejection.settlement.logs = [transfer(escrow, client, 100000000n), rejected(client)];
  assert.throws(() => verifyJobFundAttribution(rejection), /evaluator/);
});
test('zero fees follow the actual contract conditional transfers and integer payout formula', () => {
  const input = fixture(); input.platformFeeBP = 0; input.evaluatorFeeBP = 0;
  input.settlement.logs = [transfer(escrow, provider, 100000000n), completed(100000000n, 0n, 0n)];
  input.after = { client: '900000000', provider: '100000000', evaluator: '0', treasury: '0', escrow: '0' };
  const result = verifyJobFundAttribution(input); assert.equal(result.transfers.length, 2);
  assert.equal(result.jobAttributedDelta.provider, '100000000'); assert.deepEqual(result.otherActivityDelta, zero);
});
