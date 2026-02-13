import { EncryptedVault, VaultData, DAppConnection, WalletState, Account } from '../types';
import { encryptVault, decryptVault } from './crypto';

const VAULT_KEY = 'near_wallet_vault';
const CONNECTIONS_KEY = 'near_wallet_connections';
const STATE_KEY = 'near_wallet_state';

export async function saveVault(data: VaultData, password: string): Promise<void> {
  const encrypted = await encryptVault(data, password);
  await chrome.storage.local.set({ [VAULT_KEY]: encrypted });
}

export async function loadVault(password: string): Promise<VaultData> {
  const result = await chrome.storage.local.get(VAULT_KEY);
  const vault = result[VAULT_KEY] as EncryptedVault | undefined;
  
  if (!vault) {
    throw new Error('No wallet found');
  }
  
  return decryptVault(vault, password);
}

export async function hasVault(): Promise<boolean> {
  const result = await chrome.storage.local.get(VAULT_KEY);
  return !!result[VAULT_KEY];
}

export async function deleteVault(): Promise<void> {
  await chrome.storage.local.remove([VAULT_KEY, STATE_KEY, CONNECTIONS_KEY]);
}

export async function saveState(state: Partial<WalletState>): Promise<void> {
  const current = await getState();
  await chrome.storage.local.set({ [STATE_KEY]: { ...current, ...state } });
}

export async function getState(): Promise<WalletState> {
  const result = await chrome.storage.local.get(STATE_KEY);
  return result[STATE_KEY] || {
    isUnlocked: false,
    accounts: [],
    activeAccountId: null,
    network: 'mainnet',
  };
}

export async function addConnection(connection: DAppConnection): Promise<void> {
  const connections = await getConnections();
  const existing = connections.findIndex(c => c.origin === connection.origin);
  
  if (existing >= 0) {
    connections[existing] = connection;
  } else {
    connections.push(connection);
  }
  
  await chrome.storage.local.set({ [CONNECTIONS_KEY]: connections });
}

export async function removeConnection(origin: string): Promise<void> {
  const connections = await getConnections();
  const filtered = connections.filter(c => c.origin !== origin);
  await chrome.storage.local.set({ [CONNECTIONS_KEY]: filtered });
}

export async function getConnections(): Promise<DAppConnection[]> {
  const result = await chrome.storage.local.get(CONNECTIONS_KEY);
  return result[CONNECTIONS_KEY] || [];
}

export async function isConnected(origin: string): Promise<boolean> {
  const connections = await getConnections();
  return connections.some(c => c.origin === origin);
}

export async function updateAccounts(accounts: Account[]): Promise<void> {
  await saveState({ 
    accounts,
    activeAccountId: accounts.length > 0 ? accounts[0].accountId : null 
  });
}

// Session storage for temporary unlock state (cleared on browser close)
let sessionUnlockKey: string | null = null;
let sessionVaultData: VaultData | null = null;

export function setSessionData(vaultData: VaultData): void {
  sessionVaultData = vaultData;
  sessionUnlockKey = crypto.randomUUID();
}

export function getSessionData(): VaultData | null {
  return sessionVaultData;
}

export function clearSessionData(): void {
  sessionUnlockKey = null;
  sessionVaultData = null;
}

export function isSessionUnlocked(): boolean {
  return sessionVaultData !== null;
}
