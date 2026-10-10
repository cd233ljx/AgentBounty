import { mnemonicToAccount, type HDAccount } from 'viem/accounts';
import type { Address } from 'viem';

export const LOCAL_ROLES = ['client', 'provider', 'evaluator', 'treasury'] as const;
export type LocalRole = (typeof LOCAL_ROLES)[number];
export type DevelopmentRole = LocalRole | 'deployer';

// Public Anvil development accounts: never use these accounts outside chain 31337.
const DEVELOPMENT_MNEMONIC = 'test test test test test test test test test test test junk';
const ROLE_INDEX: Record<DevelopmentRole, number> = {
  client: 0, provider: 1, evaluator: 2, treasury: 3, deployer: 4,
};

export function localAccount(role: DevelopmentRole): HDAccount {
  if (!Object.hasOwn(ROLE_INDEX, role)) throw new Error('Unsupported local role');
  return mnemonicToAccount(DEVELOPMENT_MNEMONIC, { addressIndex: ROLE_INDEX[role] });
}

export function roleAddresses(): Record<DevelopmentRole, Address> {
  return Object.fromEntries(
    Object.keys(ROLE_INDEX).map((role) => [role, localAccount(role as DevelopmentRole).address]),
  ) as Record<DevelopmentRole, Address>;
}
