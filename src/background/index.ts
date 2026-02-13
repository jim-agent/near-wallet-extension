import { WalletMessage, WalletResponse } from '../types';
import { 
  getState, 
  saveState, 
  getConnections, 
  addConnection, 
  removeConnection,
  isConnected,
  getSessionData,
  setSessionData,
  clearSessionData,
  isSessionUnlocked,
  loadVault,
  saveVault,
  hasVault,
  deleteVault
} from '../utils/storage';
import { sendNear, signMessage } from '../utils/transactions';
import { 
  generateSeedPhrase, 
  deriveKeyPair, 
  validateSeedPhrase,
  getAccountBalance,
  getRecentTransactions,
  NetworkId
} from '../utils/near';

// Handle messages from content script and popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse);
  return true; // Keep channel open for async response
});

async function handleMessage(
  message: WalletMessage & { action?: string; [key: string]: unknown },
  sender: chrome.runtime.MessageSender
): Promise<WalletResponse | unknown> {
  const { type, id, action } = message;
  
  try {
    // Handle internal popup actions
    if (action) {
      return handlePopupAction(message);
    }
    
    // Handle dApp requests
    const origin = sender.origin || sender.url;
    if (!origin) {
      return { id, success: false, error: 'Unknown origin' };
    }
    
    switch (type) {
      case 'NEAR_REQUEST_ACCOUNTS':
        return handleRequestAccounts(id, origin);
      
      case 'NEAR_GET_ACCOUNTS':
        return handleGetAccounts(id, origin);
      
      case 'NEAR_SIGN_TRANSACTION':
        return handleSignTransaction(id, message.payload as Record<string, unknown>, origin);
      
      case 'NEAR_SIGN_MESSAGE':
        return handleSignMessage(id, message.payload as Record<string, unknown>, origin);
      
      case 'NEAR_DISCONNECT':
        return handleDisconnect(id, origin);
      
      default:
        return { id, success: false, error: 'Unknown message type' };
    }
  } catch (error) {
    return { 
      id, 
      success: false, 
      error: error instanceof Error ? error.message : 'Unknown error' 
    };
  }
}

async function handlePopupAction(message: Record<string, unknown>): Promise<unknown> {
  const { action } = message;
  
  switch (action) {
    case 'checkWalletExists':
      return { exists: await hasVault() };
    
    case 'createWallet': {
      const { password, seedPhrase: providedSeed } = message as { password: string; seedPhrase?: string };
      const seedPhrase = providedSeed || generateSeedPhrase();
      const { publicKey, secretKey } = deriveKeyPair(seedPhrase);
      
      // Generate implicit account ID from public key
      const accountId = publicKey.replace('ed25519:', '');
      
      await saveVault({
        accounts: [{
          accountId,
          publicKey,
          privateKey: secretKey,
          seedPhrase,
          network: 'mainnet'
        }]
      }, password);
      
      const state = await getState();
      await saveState({
        ...state,
        accounts: [{ accountId, publicKey, network: 'mainnet' }],
        activeAccountId: accountId,
      });
      
      setSessionData({
        accounts: [{
          accountId,
          publicKey,
          privateKey: secretKey,
          seedPhrase,
          network: 'mainnet'
        }]
      });
      
      return { success: true, seedPhrase, accountId };
    }
    
    case 'importWallet': {
      const { password, seedPhrase } = message as { password: string; seedPhrase: string };
      
      if (!validateSeedPhrase(seedPhrase)) {
        return { success: false, error: 'Invalid seed phrase' };
      }
      
      const { publicKey, secretKey } = deriveKeyPair(seedPhrase);
      const accountId = publicKey.replace('ed25519:', '');
      
      await saveVault({
        accounts: [{
          accountId,
          publicKey,
          privateKey: secretKey,
          seedPhrase,
          network: 'mainnet'
        }]
      }, password);
      
      await saveState({
        accounts: [{ accountId, publicKey, network: 'mainnet' }],
        activeAccountId: accountId,
        network: 'mainnet',
        isUnlocked: true
      });
      
      setSessionData({
        accounts: [{
          accountId,
          publicKey,
          privateKey: secretKey,
          seedPhrase,
          network: 'mainnet'
        }]
      });
      
      return { success: true, accountId };
    }
    
    case 'unlock': {
      const { password } = message as { password: string };
      const vaultData = await loadVault(password);
      setSessionData(vaultData);
      await saveState({ isUnlocked: true });
      return { success: true };
    }
    
    case 'lock': {
      clearSessionData();
      await saveState({ isUnlocked: false });
      return { success: true };
    }
    
    case 'isUnlocked': {
      return { unlocked: isSessionUnlocked() };
    }
    
    case 'getState': {
      const state = await getState();
      return { ...state, isUnlocked: isSessionUnlocked() };
    }
    
    case 'getBalance': {
      const { accountId, network } = message as { accountId: string; network: NetworkId };
      const balance = await getAccountBalance(accountId, network);
      return { balance };
    }
    
    case 'getTransactions': {
      const { accountId, network } = message as { accountId: string; network: NetworkId };
      const transactions = await getRecentTransactions(accountId, network);
      return { transactions };
    }
    
    case 'sendTransaction': {
      const { receiverId, amount, network } = message as { 
        receiverId: string; 
        amount: string; 
        network: NetworkId 
      };
      
      const vaultData = getSessionData();
      if (!vaultData) {
        return { success: false, error: 'Wallet is locked' };
      }
      
      const state = await getState();
      const account = vaultData.accounts.find(a => a.accountId === state.activeAccountId);
      if (!account) {
        return { success: false, error: 'No active account' };
      }
      
      const txHash = await sendNear({
        senderId: account.accountId,
        receiverId,
        amount,
        secretKey: account.privateKey,
        network
      });
      
      return { success: true, txHash };
    }
    
    case 'switchNetwork': {
      const { network } = message as { network: NetworkId };
      await saveState({ network });
      return { success: true };
    }
    
    case 'getConnections': {
      const connections = await getConnections();
      return { connections };
    }
    
    case 'disconnectSite': {
      const { origin } = message as { origin: string };
      await removeConnection(origin);
      return { success: true };
    }
    
    case 'deleteWallet': {
      await deleteVault();
      clearSessionData();
      return { success: true };
    }
    
    case 'getSeedPhrase': {
      const vaultData = getSessionData();
      if (!vaultData) {
        return { success: false, error: 'Wallet is locked' };
      }
      const state = await getState();
      const account = vaultData.accounts.find(a => a.accountId === state.activeAccountId);
      return { success: true, seedPhrase: account?.seedPhrase };
    }
    
    default:
      return { success: false, error: 'Unknown action' };
  }
}

async function handleRequestAccounts(id: string, origin: string): Promise<WalletResponse> {
  if (!isSessionUnlocked()) {
    return { id, success: false, error: 'Wallet is locked' };
  }
  
  const state = await getState();
  if (!state.activeAccountId) {
    return { id, success: false, error: 'No account available' };
  }
  
  // Auto-approve for now (production should prompt user)
  await addConnection({
    origin,
    accountId: state.activeAccountId,
    connectedAt: Date.now()
  });
  
  return { 
    id, 
    success: true, 
    result: [state.activeAccountId] 
  };
}

async function handleGetAccounts(id: string, origin: string): Promise<WalletResponse> {
  const connected = await isConnected(origin);
  if (!connected) {
    return { id, success: true, result: [] };
  }
  
  const state = await getState();
  return { 
    id, 
    success: true, 
    result: state.activeAccountId ? [state.activeAccountId] : [] 
  };
}

async function handleSignTransaction(
  id: string, 
  payload: Record<string, unknown>,
  origin: string
): Promise<WalletResponse> {
  const connected = await isConnected(origin);
  if (!connected) {
    return { id, success: false, error: 'Not connected' };
  }
  
  const vaultData = getSessionData();
  if (!vaultData) {
    return { id, success: false, error: 'Wallet is locked' };
  }
  
  // For now, auto-sign (production should prompt user)
  const state = await getState();
  const account = vaultData.accounts.find(a => a.accountId === state.activeAccountId);
  
  if (!account) {
    return { id, success: false, error: 'No active account' };
  }
  
  const { receiverId, amount } = payload;
  const txHash = await sendNear({
    senderId: account.accountId,
    receiverId: receiverId as string,
    amount: amount as string,
    secretKey: account.privateKey,
    network: state.network
  });
  
  return { id, success: true, result: { txHash } };
}

async function handleSignMessage(
  id: string,
  payload: Record<string, unknown>,
  origin: string
): Promise<WalletResponse> {
  const connected = await isConnected(origin);
  if (!connected) {
    return { id, success: false, error: 'Not connected' };
  }
  
  const vaultData = getSessionData();
  if (!vaultData) {
    return { id, success: false, error: 'Wallet is locked' };
  }
  
  const state = await getState();
  const account = vaultData.accounts.find(a => a.accountId === state.activeAccountId);
  
  if (!account) {
    return { id, success: false, error: 'No active account' };
  }
  
  const result = signMessage({
    message: payload.message as string,
    secretKey: account.privateKey,
    accountId: account.accountId
  });
  
  return { id, success: true, result };
}

async function handleDisconnect(id: string, origin: string): Promise<WalletResponse> {
  await removeConnection(origin);
  return { id, success: true };
}

// Keep service worker alive
chrome.runtime.onInstalled.addListener(() => {
  console.log('NEAR Wallet extension installed');
});
