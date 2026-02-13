// Injected script - provides window.nearWallet API for dApps

interface NearWalletProvider {
  isNearWallet: boolean;
  requestAccounts(): Promise<string[]>;
  getAccounts(): Promise<string[]>;
  signTransaction(params: { receiverId: string; amount: string }): Promise<{ txHash: string }>;
  signMessage(params: { message: string }): Promise<{ signature: string; publicKey: string }>;
  disconnect(): Promise<void>;
  on(event: string, callback: (data: unknown) => void): void;
  off(event: string, callback: (data: unknown) => void): void;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

const pendingRequests = new Map<string, PendingRequest>();
const eventListeners = new Map<string, Set<(data: unknown) => void>>();

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

function sendRequest(type: string, payload?: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const id = generateId();
    pendingRequests.set(id, { resolve, reject });
    
    window.postMessage({
      type,
      id,
      payload,
      source: 'near-dapp'
    }, '*');
    
    // Timeout after 5 minutes
    setTimeout(() => {
      if (pendingRequests.has(id)) {
        pendingRequests.delete(id);
        reject(new Error('Request timeout'));
      }
    }, 300000);
  });
}

// Listen for responses from content script
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  
  const message = event.data;
  if (!message || message.source !== 'near-wallet-extension') return;
  
  // Handle events
  if (message.type === 'NEAR_ACCOUNTS_CHANGED') {
    const listeners = eventListeners.get('accountsChanged');
    listeners?.forEach(callback => callback(message.accounts));
    return;
  }
  
  // Handle request responses
  const pending = pendingRequests.get(message.id);
  if (pending) {
    pendingRequests.delete(message.id);
    if (message.success) {
      pending.resolve(message.result);
    } else {
      pending.reject(new Error(message.error || 'Request failed'));
    }
  }
});

const nearWallet: NearWalletProvider = {
  isNearWallet: true,
  
  async requestAccounts(): Promise<string[]> {
    const result = await sendRequest('NEAR_REQUEST_ACCOUNTS');
    return result as string[];
  },
  
  async getAccounts(): Promise<string[]> {
    const result = await sendRequest('NEAR_GET_ACCOUNTS');
    return result as string[];
  },
  
  async signTransaction(params: { receiverId: string; amount: string }): Promise<{ txHash: string }> {
    const result = await sendRequest('NEAR_SIGN_TRANSACTION', params);
    return result as { txHash: string };
  },
  
  async signMessage(params: { message: string }): Promise<{ signature: string; publicKey: string }> {
    const result = await sendRequest('NEAR_SIGN_MESSAGE', params);
    return result as { signature: string; publicKey: string };
  },
  
  async disconnect(): Promise<void> {
    await sendRequest('NEAR_DISCONNECT');
  },
  
  on(event: string, callback: (data: unknown) => void): void {
    if (!eventListeners.has(event)) {
      eventListeners.set(event, new Set());
    }
    eventListeners.get(event)!.add(callback);
  },
  
  off(event: string, callback: (data: unknown) => void): void {
    eventListeners.get(event)?.delete(callback);
  }
};

// Expose to window
(window as Window & { nearWallet?: NearWalletProvider }).nearWallet = nearWallet;

// Announce wallet availability
window.dispatchEvent(new CustomEvent('nearWalletLoaded', { detail: nearWallet }));
