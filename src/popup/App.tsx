import React, { useState, useEffect, useCallback } from 'react';
import { WalletState, DAppConnection } from '../types';
import { formatNearAmount, NetworkId, truncateAccountId, NETWORKS } from '../utils/near';

type Screen = 'loading' | 'welcome' | 'create' | 'import' | 'unlock' | 'main' | 'send' | 'settings' | 'backup' | 'connections';

interface AppState extends WalletState {
  balance: string;
  transactions: TransactionDisplay[];
}

interface TransactionDisplay {
  hash: string;
  type: 'send' | 'receive';
  amount: string;
  address: string;
  timestamp: number;
}

async function sendMessage(action: string, payload?: Record<string, unknown>): Promise<unknown> {
  return chrome.runtime.sendMessage({ action, ...payload });
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('loading');
  const [state, setState] = useState<AppState>({
    isUnlocked: false,
    accounts: [],
    activeAccountId: null,
    network: 'mainnet',
    balance: '0',
    transactions: [],
  });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [seedPhrase, setSeedPhrase] = useState('');
  const [newSeedPhrase, setNewSeedPhrase] = useState('');
  const [sendTo, setSendTo] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const [connections, setConnections] = useState<DAppConnection[]>([]);
  const [tab, setTab] = useState<'activity' | 'assets'>('activity');

  const refreshBalance = useCallback(async () => {
    if (state.activeAccountId) {
      const result = await sendMessage('getBalance', { 
        accountId: state.activeAccountId, 
        network: state.network 
      }) as { balance: string };
      setState(s => ({ ...s, balance: result.balance }));
    }
  }, [state.activeAccountId, state.network]);

  const refreshTransactions = useCallback(async () => {
    if (state.activeAccountId) {
      const result = await sendMessage('getTransactions', { 
        accountId: state.activeAccountId, 
        network: state.network 
      }) as { transactions: Array<{
        transaction_hash: string;
        signer_account_id: string;
        receiver_account_id: string;
        deposit?: string;
        block_timestamp: string;
      }> };
      
      const txs: TransactionDisplay[] = (result.transactions || []).map(tx => ({
        hash: tx.transaction_hash,
        type: tx.signer_account_id === state.activeAccountId ? 'send' : 'receive',
        amount: tx.deposit || '0',
        address: tx.signer_account_id === state.activeAccountId 
          ? tx.receiver_account_id 
          : tx.signer_account_id,
        timestamp: parseInt(tx.block_timestamp) / 1000000,
      }));
      
      setState(s => ({ ...s, transactions: txs }));
    }
  }, [state.activeAccountId, state.network]);

  useEffect(() => {
    async function init() {
      const exists = await sendMessage('checkWalletExists') as { exists: boolean };
      
      if (!exists.exists) {
        setScreen('welcome');
        return;
      }
      
      const walletState = await sendMessage('getState') as WalletState;
      setState(s => ({ ...s, ...walletState }));
      
      if (walletState.isUnlocked) {
        setScreen('main');
      } else {
        setScreen('unlock');
      }
    }
    init();
  }, []);

  useEffect(() => {
    if (screen === 'main' && state.activeAccountId) {
      refreshBalance();
      refreshTransactions();
    }
  }, [screen, state.activeAccountId, refreshBalance, refreshTransactions]);

  const handleCreateWallet = async () => {
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    
    setLoading(true);
    setError('');
    
    try {
      const result = await sendMessage('createWallet', { password }) as { 
        success: boolean; 
        seedPhrase: string; 
        accountId: string;
        error?: string;
      };
      
      if (result.success) {
        setNewSeedPhrase(result.seedPhrase);
        setState(s => ({ 
          ...s, 
          isUnlocked: true, 
          activeAccountId: result.accountId,
          accounts: [{ accountId: result.accountId, publicKey: '', network: 'mainnet' }]
        }));
      } else {
        setError(result.error || 'Failed to create wallet');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create wallet');
    } finally {
      setLoading(false);
    }
  };

  const handleImportWallet = async () => {
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (!seedPhrase.trim()) {
      setError('Please enter your seed phrase');
      return;
    }
    
    setLoading(true);
    setError('');
    
    try {
      const result = await sendMessage('importWallet', { 
        password, 
        seedPhrase: seedPhrase.trim() 
      }) as { success: boolean; accountId?: string; error?: string };
      
      if (result.success) {
        setState(s => ({ 
          ...s, 
          isUnlocked: true, 
          activeAccountId: result.accountId!,
          accounts: [{ accountId: result.accountId!, publicKey: '', network: 'mainnet' }]
        }));
        setScreen('main');
      } else {
        setError(result.error || 'Failed to import wallet');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to import wallet');
    } finally {
      setLoading(false);
    }
  };

  const handleUnlock = async () => {
    setLoading(true);
    setError('');
    
    try {
      const result = await sendMessage('unlock', { password }) as { success: boolean; error?: string };
      
      if (result.success) {
        const walletState = await sendMessage('getState') as WalletState;
        setState(s => ({ ...s, ...walletState, isUnlocked: true }));
        setScreen('main');
        setPassword('');
      } else {
        setError(result.error || 'Invalid password');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to unlock');
    } finally {
      setLoading(false);
    }
  };

  const handleLock = async () => {
    await sendMessage('lock');
    setState(s => ({ ...s, isUnlocked: false }));
    setScreen('unlock');
  };

  const handleSend = async () => {
    if (!sendTo.trim()) {
      setError('Please enter recipient address');
      return;
    }
    if (!sendAmount || parseFloat(sendAmount) <= 0) {
      setError('Please enter a valid amount');
      return;
    }
    
    setLoading(true);
    setError('');
    
    try {
      const result = await sendMessage('sendTransaction', {
        receiverId: sendTo.trim(),
        amount: sendAmount,
        network: state.network
      }) as { success: boolean; txHash?: string; error?: string };
      
      if (result.success) {
        setSuccess(`Transaction sent! Hash: ${result.txHash?.slice(0, 16)}...`);
        setSendTo('');
        setSendAmount('');
        refreshBalance();
        refreshTransactions();
        setTimeout(() => {
          setSuccess('');
          setScreen('main');
        }, 3000);
      } else {
        setError(result.error || 'Transaction failed');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Transaction failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchNetwork = async () => {
    const newNetwork: NetworkId = state.network === 'mainnet' ? 'testnet' : 'mainnet';
    await sendMessage('switchNetwork', { network: newNetwork });
    setState(s => ({ ...s, network: newNetwork }));
  };

  const handleCopyAccountId = () => {
    if (state.activeAccountId) {
      navigator.clipboard.writeText(state.activeAccountId);
      setSuccess('Copied!');
      setTimeout(() => setSuccess(''), 2000);
    }
  };

  const loadConnections = async () => {
    const result = await sendMessage('getConnections') as { connections: DAppConnection[] };
    setConnections(result.connections);
    setScreen('connections');
  };

  const handleDisconnect = async (origin: string) => {
    await sendMessage('disconnectSite', { origin });
    loadConnections();
  };

  const handleShowBackup = async () => {
    const result = await sendMessage('getSeedPhrase') as { success: boolean; seedPhrase?: string };
    if (result.success && result.seedPhrase) {
      setNewSeedPhrase(result.seedPhrase);
      setScreen('backup');
    }
  };

  // Render screens
  if (screen === 'loading') {
    return (
      <div className="app">
        <div className="loading" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <div className="spinner"></div>
        </div>
      </div>
    );
  }

  if (screen === 'welcome') {
    return (
      <div className="app">
        <div className="welcome-screen">
          <h2>🌐 NEAR Wallet</h2>
          <p>Secure, simple wallet for the NEAR blockchain. Store, send, and manage your NEAR tokens.</p>
          <div className="welcome-actions">
            <button className="btn btn-primary" onClick={() => setScreen('create')}>
              Create New Wallet
            </button>
            <button className="btn btn-secondary" onClick={() => setScreen('import')}>
              Import Existing Wallet
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'create') {
    if (newSeedPhrase) {
      return (
        <div className="app">
          <div className="content">
            <h2 style={{ marginBottom: 16 }}>🔐 Backup Seed Phrase</h2>
            <div className="warning-box">
              ⚠️ Write down these words in order and store them safely. This is the ONLY way to recover your wallet!
            </div>
            <div className="seed-phrase">
              <div className="seed-words">
                {newSeedPhrase.split(' ').map((word, i) => (
                  <div key={i} className="seed-word">
                    <span>{i + 1}.</span>{word}
                  </div>
                ))}
              </div>
            </div>
            <button 
              className="btn btn-primary" 
              onClick={() => {
                setNewSeedPhrase('');
                setPassword('');
                setConfirmPassword('');
                setScreen('main');
              }}
            >
              I've Saved My Seed Phrase
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="app">
        <div className="content">
          <button className="back-btn" onClick={() => setScreen('welcome')}>
            ← Back
          </button>
          <h2 style={{ marginBottom: 16 }}>Create New Wallet</h2>
          {error && <div className="error-message">{error}</div>}
          <div className="form-group">
            <label>Password</label>
            <input 
              type="password" 
              value={password} 
              onChange={e => setPassword(e.target.value)}
              placeholder="Min 8 characters"
            />
          </div>
          <div className="form-group">
            <label>Confirm Password</label>
            <input 
              type="password" 
              value={confirmPassword} 
              onChange={e => setConfirmPassword(e.target.value)}
              placeholder="Confirm password"
            />
          </div>
          <button 
            className="btn btn-primary" 
            onClick={handleCreateWallet}
            disabled={loading}
          >
            {loading ? 'Creating...' : 'Create Wallet'}
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'import') {
    return (
      <div className="app">
        <div className="content">
          <button className="back-btn" onClick={() => setScreen('welcome')}>
            ← Back
          </button>
          <h2 style={{ marginBottom: 16 }}>Import Wallet</h2>
          {error && <div className="error-message">{error}</div>}
          <div className="form-group">
            <label>Seed Phrase</label>
            <textarea 
              value={seedPhrase} 
              onChange={e => setSeedPhrase(e.target.value)}
              placeholder="Enter your 12 or 24 word seed phrase"
            />
          </div>
          <div className="form-group">
            <label>New Password</label>
            <input 
              type="password" 
              value={password} 
              onChange={e => setPassword(e.target.value)}
              placeholder="Min 8 characters"
            />
          </div>
          <button 
            className="btn btn-primary" 
            onClick={handleImportWallet}
            disabled={loading}
          >
            {loading ? 'Importing...' : 'Import Wallet'}
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'unlock') {
    return (
      <div className="app">
        <div className="lock-screen">
          <div className="lock-icon">🔒</div>
          <h2 style={{ marginBottom: 20 }}>Unlock Wallet</h2>
          {error && <div className="error-message">{error}</div>}
          <div className="form-group" style={{ width: '100%', maxWidth: 280 }}>
            <input 
              type="password" 
              value={password} 
              onChange={e => setPassword(e.target.value)}
              placeholder="Enter password"
              onKeyDown={e => e.key === 'Enter' && handleUnlock()}
            />
          </div>
          <button 
            className="btn btn-primary" 
            onClick={handleUnlock}
            disabled={loading}
            style={{ width: '100%', maxWidth: 280 }}
          >
            {loading ? 'Unlocking...' : 'Unlock'}
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'send') {
    return (
      <div className="app">
        <div className="header">
          <h1>Send NEAR</h1>
        </div>
        <div className="content">
          <button className="back-btn" onClick={() => setScreen('main')}>
            ← Back
          </button>
          {error && <div className="error-message">{error}</div>}
          {success && <div className="success-message">{success}</div>}
          <div className="form-group">
            <label>Recipient Address</label>
            <input 
              type="text" 
              value={sendTo} 
              onChange={e => setSendTo(e.target.value)}
              placeholder="account.near or implicit address"
            />
          </div>
          <div className="form-group">
            <label>Amount (NEAR)</label>
            <input 
              type="number" 
              value={sendAmount} 
              onChange={e => setSendAmount(e.target.value)}
              placeholder="0.0"
              step="0.01"
            />
          </div>
          <p style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 16 }}>
            Available: {formatNearAmount(state.balance)} NEAR
          </p>
          <button 
            className="btn btn-primary" 
            onClick={handleSend}
            disabled={loading}
          >
            {loading ? 'Sending...' : 'Send'}
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'settings') {
    return (
      <div className="app">
        <div className="header">
          <h1>Settings</h1>
        </div>
        <div className="content">
          <button className="back-btn" onClick={() => setScreen('main')}>
            ← Back
          </button>
          <div className="settings-item" onClick={handleShowBackup}>
            <span className="settings-label">🔐 View Seed Phrase</span>
            <span className="settings-arrow">→</span>
          </div>
          <div className="settings-item" onClick={loadConnections}>
            <span className="settings-label">🔗 Connected Sites</span>
            <span className="settings-arrow">→</span>
          </div>
          <div className="settings-item" onClick={handleSwitchNetwork}>
            <span className="settings-label">🌐 Network: {state.network}</span>
            <span className="settings-arrow">→</span>
          </div>
          <button className="btn btn-danger" onClick={handleLock}>
            Lock Wallet
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'backup') {
    return (
      <div className="app">
        <div className="content">
          <button className="back-btn" onClick={() => { setNewSeedPhrase(''); setScreen('settings'); }}>
            ← Back
          </button>
          <h2 style={{ marginBottom: 16 }}>🔐 Your Seed Phrase</h2>
          <div className="warning-box">
            ⚠️ Never share your seed phrase with anyone!
          </div>
          <div className="seed-phrase">
            <div className="seed-words">
              {newSeedPhrase.split(' ').map((word, i) => (
                <div key={i} className="seed-word">
                  <span>{i + 1}.</span>{word}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'connections') {
    return (
      <div className="app">
        <div className="header">
          <h1>Connected Sites</h1>
        </div>
        <div className="content">
          <button className="back-btn" onClick={() => setScreen('settings')}>
            ← Back
          </button>
          {connections.length === 0 ? (
            <div className="empty-state">No connected sites</div>
          ) : (
            connections.map(conn => (
              <div key={conn.origin} className="connection-item">
                <span className="connection-origin">{new URL(conn.origin).hostname}</span>
                <button 
                  className="disconnect-btn"
                  onClick={() => handleDisconnect(conn.origin)}
                >
                  Disconnect
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // Main screen
  return (
    <div className="app">
      <div className="header">
        <h1>NEAR Wallet</h1>
        <button 
          className={`network-badge ${state.network}`}
          onClick={handleSwitchNetwork}
        >
          {state.network}
        </button>
      </div>
      <div className="content">
        {success && <div className="success-message">{success}</div>}
        <div className="balance-card">
          <div className="balance-label">Total Balance</div>
          <div className="balance-amount">{formatNearAmount(state.balance)} Ⓝ</div>
          <div 
            className="account-id" 
            onClick={handleCopyAccountId}
            title="Click to copy"
          >
            {state.activeAccountId ? truncateAccountId(state.activeAccountId, 32) : 'No account'}
          </div>
        </div>
        
        <div className="actions">
          <button className="action-btn primary" onClick={() => setScreen('send')}>
            ↑ Send
          </button>
          <button className="action-btn secondary" onClick={handleCopyAccountId}>
            ↓ Receive
          </button>
          <button className="action-btn secondary" onClick={() => setScreen('settings')}>
            ⚙️
          </button>
        </div>

        <div className="tabs">
          <button 
            className={`tab ${tab === 'activity' ? 'active' : ''}`}
            onClick={() => setTab('activity')}
          >
            Activity
          </button>
          <button 
            className={`tab ${tab === 'assets' ? 'active' : ''}`}
            onClick={() => setTab('assets')}
          >
            Assets
          </button>
        </div>

        <div className="transaction-list">
          {tab === 'activity' ? (
            state.transactions.length === 0 ? (
              <div className="empty-state">No transactions yet</div>
            ) : (
              state.transactions.slice(0, 10).map(tx => (
                <div key={tx.hash} className="transaction-item">
                  <div className={`tx-icon ${tx.type}`}>
                    {tx.type === 'send' ? '↑' : '↓'}
                  </div>
                  <div className="tx-details">
                    <div className="tx-type">{tx.type === 'send' ? 'Sent' : 'Received'}</div>
                    <div className="tx-address">{truncateAccountId(tx.address, 20)}</div>
                  </div>
                  <div className={`tx-amount ${tx.type}`}>
                    {tx.type === 'send' ? '-' : '+'}{formatNearAmount(tx.amount)} Ⓝ
                  </div>
                </div>
              ))
            )
          ) : (
            <div className="transaction-item">
              <div className="tx-icon receive">Ⓝ</div>
              <div className="tx-details">
                <div className="tx-type">NEAR</div>
                <div className="tx-address">Native token</div>
              </div>
              <div className="tx-amount" style={{ color: '#fff' }}>
                {formatNearAmount(state.balance)} Ⓝ
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
