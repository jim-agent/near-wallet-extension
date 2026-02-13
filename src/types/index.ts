export interface Account {
  accountId: string;
  publicKey: string;
  network: 'mainnet' | 'testnet';
}

export interface WalletState {
  isUnlocked: boolean;
  accounts: Account[];
  activeAccountId: string | null;
  network: 'mainnet' | 'testnet';
}

export interface Transaction {
  hash: string;
  signerId: string;
  receiverId: string;
  amount: string;
  timestamp: number;
  status: 'success' | 'failure' | 'pending';
  type: 'send' | 'receive' | 'contract';
}

export interface EncryptedVault {
  salt: string;
  iv: string;
  data: string;
}

export interface VaultData {
  accounts: {
    accountId: string;
    publicKey: string;
    privateKey: string;
    seedPhrase?: string;
    network: 'mainnet' | 'testnet';
  }[];
}

export type MessageType = 
  | 'NEAR_CONNECT'
  | 'NEAR_DISCONNECT'
  | 'NEAR_SIGN_TRANSACTION'
  | 'NEAR_SIGN_MESSAGE'
  | 'NEAR_GET_ACCOUNTS'
  | 'NEAR_REQUEST_ACCOUNTS';

export interface WalletMessage {
  type: MessageType;
  id: string;
  payload?: unknown;
}

export interface WalletResponse {
  id: string;
  success: boolean;
  result?: unknown;
  error?: string;
}

export interface DAppConnection {
  origin: string;
  accountId: string;
  connectedAt: number;
}
