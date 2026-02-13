// Content script - bridges between webpage and extension

// Inject the provider script into the page
const script = document.createElement('script');
script.src = chrome.runtime.getURL('injected.js');
script.onload = function() {
  (this as HTMLScriptElement).remove();
};
(document.head || document.documentElement).appendChild(script);

// Listen for messages from the injected script
window.addEventListener('message', async (event) => {
  // Only accept messages from the same frame
  if (event.source !== window) return;
  
  const message = event.data;
  if (!message || !message.type || !message.type.startsWith('NEAR_')) return;
  if (message.source === 'near-wallet-extension') return; // Ignore our own messages
  
  try {
    // Forward to background script
    const response = await chrome.runtime.sendMessage(message);
    
    // Send response back to page
    window.postMessage({
      ...response,
      source: 'near-wallet-extension'
    }, '*');
  } catch (error) {
    window.postMessage({
      id: message.id,
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      source: 'near-wallet-extension'
    }, '*');
  }
});

// Listen for messages from background script
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'NEAR_ACCOUNTS_CHANGED') {
    window.postMessage({
      type: 'NEAR_ACCOUNTS_CHANGED',
      accounts: message.accounts,
      source: 'near-wallet-extension'
    }, '*');
  }
  sendResponse({ received: true });
  return true;
});
