import * as bip39 from 'bip39';
import { derivePath } from 'ed25519-hd-key';
import * as nacl from 'tweetnacl';
import bs58 from 'bs58';
import BN from 'bn.js';

export const NETWORKS = {
  mainnet: {
    networkId: 'mainnet',
    nodeUrl: 'https://rpc.mainnet.near.org',
    explorerUrl: 'https://nearblocks.io',
  },
  testnet: {
    networkId: 'testnet',
    nodeUrl: 'https://rpc.testnet.near.org',
    explorerUrl: 'https://testnet.nearblocks.io',
  },
};

export type NetworkId = keyof typeof NETWORKS;

export function generateSeedPhrase(): string {
  return bip39.generateMnemonic(256);
}

export function validateSeedPhrase(seedPhrase: string): boolean {
  return bip39.validateMnemonic(seedPhrase);
}

export interface KeyPairResult {
  publicKey: string;
  secretKey: string;
}

export function deriveKeyPair(seedPhrase: string, accountIndex: number = 0): KeyPairResult {
  const seed = bip39.mnemonicToSeedSync(seedPhrase);
  const path = `m/44'/397'/0'/0'/${accountIndex}'`;
  const { key } = derivePath(path, seed.toString('hex'));
  
  const keyPair = nacl.sign.keyPair.fromSeed(key);
  
  // NEAR format: ed25519:BASE58_PUBLIC_KEY
  const publicKeyBase58 = bs58.encode(keyPair.publicKey);
  const secretKeyBase58 = bs58.encode(keyPair.secretKey);
  
  return {
    publicKey: `ed25519:${publicKeyBase58}`,
    secretKey: `ed25519:${secretKeyBase58}`,
  };
}

export async function rpcCall(network: NetworkId, method: string, params: unknown): Promise<unknown> {
  const response = await fetch(NETWORKS[network].nodeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method,
      params,
    }),
  });

  const data = await response.json();
  if (data.error) {
    throw new Error(data.error.message || 'RPC Error');
  }
  return data.result;
}

export async function getAccountBalance(accountId: string, network: NetworkId): Promise<string> {
  try {
    const result = await rpcCall(network, 'query', {
      request_type: 'view_account',
      finality: 'final',
      account_id: accountId,
    }) as { amount: string };
    return result.amount;
  } catch (error) {
    if ((error as Error).message?.includes('does not exist')) {
      return '0';
    }
    throw error;
  }
}

export function formatNearAmount(yoctoNear: string): string {
  const NEAR_DECIMALS = 24;
  const yocto = new BN(yoctoNear);
  const nearDivisor = new BN(10).pow(new BN(NEAR_DECIMALS));
  
  const wholePart = yocto.div(nearDivisor);
  const remainder = yocto.mod(nearDivisor);
  
  const paddedRemainder = remainder.toString().padStart(NEAR_DECIMALS, '0');
  const significantDecimals = paddedRemainder.slice(0, 5).replace(/0+$/, '') || '0';
  
  if (wholePart.isZero() && remainder.isZero()) {
    return '0';
  }
  
  if (significantDecimals === '0') {
    return wholePart.toString();
  }
  
  return `${wholePart.toString()}.${significantDecimals}`;
}

export function parseNearAmount(near: string): string {
  const NEAR_DECIMALS = 24;
  const parts = near.split('.');
  const wholePart = parts[0] || '0';
  const decimalPart = (parts[1] || '').padEnd(NEAR_DECIMALS, '0').slice(0, NEAR_DECIMALS);
  
  return new BN(wholePart + decimalPart).toString();
}

export async function getAccessKeys(accountId: string, network: NetworkId): Promise<unknown[]> {
  try {
    const result = await rpcCall(network, 'query', {
      request_type: 'view_access_key_list',
      finality: 'final',
      account_id: accountId,
    }) as { keys: unknown[] };
    return result.keys;
  } catch {
    return [];
  }
}

export async function getRecentTransactions(accountId: string, network: NetworkId): Promise<unknown[]> {
  // Using Nearblocks API for transaction history
  const baseUrl = network === 'mainnet' 
    ? 'https://api.nearblocks.io/v1' 
    : 'https://api-testnet.nearblocks.io/v1';
  
  try {
    const response = await fetch(`${baseUrl}/account/${accountId}/txns?per_page=20`);
    const data = await response.json();
    return data.txns || [];
  } catch {
    return [];
  }
}

export function truncateAccountId(accountId: string, maxLength: number = 20): string {
  if (accountId.length <= maxLength) return accountId;
  const start = accountId.slice(0, 8);
  const end = accountId.slice(-8);
  return `${start}...${end}`;
}

export function getKeyPairFromSecret(secretKey: string): nacl.SignKeyPair {
  const parts = secretKey.split(':');
  const keyData = bs58.decode(parts[1] || parts[0]);
  return {
    publicKey: keyData.slice(32),
    secretKey: keyData
  };
}
