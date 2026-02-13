# NEAR Wallet Browser Extension

A simple and secure browser extension wallet for the NEAR blockchain. Built with TypeScript, React, and Manifest V3.

## Features

- ✅ **Account Management**: Generate new wallets or import existing via seed phrase
- ✅ **View Balance**: Real-time NEAR balance display
- ✅ **Send NEAR**: Transfer NEAR tokens to any account
- ✅ **Transaction History**: View recent transactions
- ✅ **Network Switching**: Support for Mainnet and Testnet
- ✅ **dApp Integration**: Inject wallet provider for seamless dApp connectivity
- ✅ **Secure Storage**: AES-256-GCM encrypted key storage

## Installation

### Development

1. Install dependencies:
```bash
npm install
```

2. Build the extension:
```bash
npm run build
```

3. Load in Chrome:
   - Navigate to `chrome://extensions/`
   - Enable "Developer mode"
   - Click "Load unpacked"
   - Select the `dist` folder

4. Load in Firefox:
   - Navigate to `about:debugging#/runtime/this-firefox`
   - Click "Load Temporary Add-on"
   - Select any file in the `dist` folder

### Development Mode

```bash
npm run dev
```

This will watch for changes and rebuild automatically.

## Architecture

```
src/
├── popup/          # React popup UI
│   ├── App.tsx     # Main application component
│   ├── index.tsx   # Entry point
│   └── styles.css  # Styling
├── background/     # Service worker (Manifest V3)
│   └── index.ts    # Message handling, wallet operations
├── content/        # Content scripts
│   ├── index.ts    # Bridge between page and extension
│   └── injected.ts # Injected wallet provider (window.nearWallet)
├── utils/          # Utility functions
│   ├── crypto.ts   # Encryption/decryption
│   ├── near.ts     # NEAR-specific utilities
│   ├── storage.ts  # Chrome storage wrapper
│   └── transactions.ts # Transaction building/signing
└── types/          # TypeScript type definitions
```

## Security

### Key Storage
- Private keys are encrypted using AES-256-GCM
- Password-derived keys use PBKDF2 with 100,000 iterations
- Keys are never exposed outside the extension
- Session data is cleared on browser close

### dApp Integration
- Sites must request connection approval
- Users can view and revoke connected sites
- Transactions require wallet to be unlocked

## dApp Integration

### Using the Wallet

The extension injects `window.nearWallet` into every page. dApps can use it as follows:

```javascript
// Check if wallet is available
if (window.nearWallet) {
  // Request account access
  const accounts = await window.nearWallet.requestAccounts();
  console.log('Connected accounts:', accounts);

  // Sign a transaction
  const result = await window.nearWallet.signTransaction({
    receiverId: 'recipient.near',
    amount: '1.5'  // in NEAR
  });
  console.log('Transaction hash:', result.txHash);

  // Sign a message
  const { signature, publicKey } = await window.nearWallet.signMessage({
    message: 'Hello NEAR!'
  });

  // Listen for account changes
  window.nearWallet.on('accountsChanged', (accounts) => {
    console.log('Accounts changed:', accounts);
  });

  // Disconnect
  await window.nearWallet.disconnect();
}
```

### Wallet Events

```javascript
// Listen for wallet availability
window.addEventListener('nearWalletLoaded', (event) => {
  const wallet = event.detail;
  // Wallet is ready to use
});
```

## API Reference

### window.nearWallet

| Method | Description | Returns |
|--------|-------------|---------|
| `requestAccounts()` | Request user to connect accounts | `Promise<string[]>` |
| `getAccounts()` | Get currently connected accounts | `Promise<string[]>` |
| `signTransaction(params)` | Sign and broadcast a transaction | `Promise<{txHash: string}>` |
| `signMessage(params)` | Sign an arbitrary message | `Promise<{signature: string, publicKey: string}>` |
| `disconnect()` | Disconnect the current site | `Promise<void>` |
| `on(event, callback)` | Subscribe to events | `void` |
| `off(event, callback)` | Unsubscribe from events | `void` |

## License

MIT

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.
