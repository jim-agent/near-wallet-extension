import * as nacl from 'tweetnacl';
import { parseNearAmount, rpcCall, NetworkId, getKeyPairFromSecret } from './near';
import BN from 'bn.js';
import bs58 from 'bs58';

export interface SendTransactionParams {
  senderId: string;
  receiverId: string;
  amount: string; // in NEAR
  secretKey: string;
  network: NetworkId;
}

// Simple SHA-256 implementation using SubtleCrypto
async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', data.buffer as ArrayBuffer);
  return new Uint8Array(hashBuffer);
}

// Borsh serialization helpers
function serializeU32(value: number): Uint8Array {
  const buffer = new Uint8Array(4);
  buffer[0] = value & 0xff;
  buffer[1] = (value >> 8) & 0xff;
  buffer[2] = (value >> 16) & 0xff;
  buffer[3] = (value >> 24) & 0xff;
  return buffer;
}

function serializeU64(value: BN): Uint8Array {
  const buffer = new Uint8Array(8);
  const bytes = value.toArray('le', 8);
  for (let i = 0; i < 8; i++) {
    buffer[i] = bytes[i] || 0;
  }
  return buffer;
}

function serializeU128(value: BN): Uint8Array {
  const buffer = new Uint8Array(16);
  const bytes = value.toArray('le', 16);
  for (let i = 0; i < 16; i++) {
    buffer[i] = bytes[i] || 0;
  }
  return buffer;
}

function serializeString(str: string): Uint8Array {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(str);
  const lengthBytes = serializeU32(bytes.length);
  const result = new Uint8Array(lengthBytes.length + bytes.length);
  result.set(lengthBytes, 0);
  result.set(bytes, lengthBytes.length);
  return result;
}

function serializePublicKey(publicKey: string): Uint8Array {
  // Format: ed25519:BASE58_KEY
  const parts = publicKey.split(':');
  const keyType = parts[0] === 'ed25519' ? 0 : 1;
  const keyData = bs58.decode(parts[1] || parts[0]);
  
  const result = new Uint8Array(1 + keyData.length);
  result[0] = keyType;
  result.set(keyData, 1);
  return result;
}

function serializeTransferAction(amount: BN): Uint8Array {
  // Action type 3 = Transfer
  const actionType = new Uint8Array([3]);
  const amountBytes = serializeU128(amount);
  
  const result = new Uint8Array(1 + amountBytes.length);
  result.set(actionType, 0);
  result.set(amountBytes, 1);
  return result;
}

function serializeTransaction(
  signerId: string,
  publicKey: string,
  nonce: number,
  receiverId: string,
  blockHash: Uint8Array,
  actions: Uint8Array[]
): Uint8Array {
  const signerIdBytes = serializeString(signerId);
  const publicKeyBytes = serializePublicKey(publicKey);
  const nonceBytes = serializeU64(new BN(nonce));
  const receiverIdBytes = serializeString(receiverId);
  const blockHashBytes = blockHash;
  
  // Actions array
  const actionsLengthBytes = serializeU32(actions.length);
  const actionsBytes = actions.reduce((acc, action) => {
    const result = new Uint8Array(acc.length + action.length);
    result.set(acc, 0);
    result.set(action, acc.length);
    return result;
  }, new Uint8Array(0));
  
  // Combine all parts
  const totalLength = 
    signerIdBytes.length + 
    publicKeyBytes.length + 
    nonceBytes.length + 
    receiverIdBytes.length + 
    blockHashBytes.length + 
    actionsLengthBytes.length + 
    actionsBytes.length;
  
  const result = new Uint8Array(totalLength);
  let offset = 0;
  
  result.set(signerIdBytes, offset); offset += signerIdBytes.length;
  result.set(publicKeyBytes, offset); offset += publicKeyBytes.length;
  result.set(nonceBytes, offset); offset += nonceBytes.length;
  result.set(receiverIdBytes, offset); offset += receiverIdBytes.length;
  result.set(blockHashBytes, offset); offset += blockHashBytes.length;
  result.set(actionsLengthBytes, offset); offset += actionsLengthBytes.length;
  result.set(actionsBytes, offset);
  
  return result;
}

function serializeSignedTransaction(
  transaction: Uint8Array,
  signature: Uint8Array,
  keyType: number = 0
): Uint8Array {
  // Signature: keyType (1 byte) + signature (64 bytes)
  const signatureBytes = new Uint8Array(1 + signature.length);
  signatureBytes[0] = keyType;
  signatureBytes.set(signature, 1);
  
  const result = new Uint8Array(signatureBytes.length + transaction.length);
  result.set(signatureBytes, 0);
  result.set(transaction, signatureBytes.length);
  
  return result;
}

export async function sendNear(params: SendTransactionParams): Promise<string> {
  const { senderId, receiverId, amount, secretKey, network } = params;
  
  // Create key pair from secret
  const keyPair = getKeyPairFromSecret(secretKey);
  const publicKeyBase58 = bs58.encode(keyPair.publicKey);
  const publicKey = `ed25519:${publicKeyBase58}`;
  
  // Get access key info
  const accessKeyResult = await rpcCall(network, 'query', {
    request_type: 'view_access_key',
    finality: 'final',
    account_id: senderId,
    public_key: publicKey,
  }) as { nonce: number; block_hash: string };
  
  const nonce = accessKeyResult.nonce + 1;
  const blockHash = bs58.decode(accessKeyResult.block_hash);
  
  // Create transfer action
  const yoctoAmount = parseNearAmount(amount);
  const transferAction = serializeTransferAction(new BN(yoctoAmount));
  
  // Serialize transaction
  const txBytes = serializeTransaction(
    senderId,
    publicKey,
    nonce,
    receiverId,
    blockHash,
    [transferAction]
  );
  
  // Sign transaction
  const txHash = await sha256(txBytes);
  const signature = nacl.sign.detached(txHash, keyPair.secretKey);
  
  // Serialize signed transaction
  const signedTxBytes = serializeSignedTransaction(txBytes, signature);
  
  // Broadcast transaction
  const result = await rpcCall(network, 'broadcast_tx_commit', [
    Buffer.from(signedTxBytes).toString('base64')
  ]) as { transaction: { hash: string } };
  
  return result.transaction.hash;
}

export function getPublicKeyFromSecret(secretKey: string): string {
  const keyPair = getKeyPairFromSecret(secretKey);
  return `ed25519:${bs58.encode(keyPair.publicKey)}`;
}

export async function getTransactionStatus(
  txHash: string,
  senderId: string,
  network: NetworkId
): Promise<{ status: string; receipts: unknown[] }> {
  const result = await rpcCall(network, 'tx', {
    tx_hash: txHash,
    sender_account_id: senderId,
    wait_until: 'EXECUTED',
  }) as { status: unknown; receipts_outcome: unknown[] };
  
  return {
    status: typeof result.status === 'object' ? 'success' : 'failure',
    receipts: result.receipts_outcome,
  };
}

export interface SignMessageParams {
  message: string;
  secretKey: string;
  accountId: string;
}

export function signMessage(params: SignMessageParams): { signature: string; publicKey: string } {
  const { message, secretKey } = params;
  const keyPair = getKeyPairFromSecret(secretKey);
  const messageBytes = new TextEncoder().encode(message);
  const signature = nacl.sign.detached(messageBytes, keyPair.secretKey);
  
  return {
    signature: Buffer.from(signature).toString('base64'),
    publicKey: `ed25519:${bs58.encode(keyPair.publicKey)}`,
  };
}
