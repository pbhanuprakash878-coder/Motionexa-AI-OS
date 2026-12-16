import crypto from 'node:crypto';

export type DetailedConnectionStatus =
  | 'NOT_CONNECTED'
  | 'AUTHORIZATION_REQUIRED'
  | 'CONNECTED'
  | 'ERROR'
  | 'DISCONNECTED';

interface EncryptedPayload {
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface GmailVaultRecord {
  status: DetailedConnectionStatus;
  emailAddress: string;
  expectedEmail: string;
  encryptedAccessToken: EncryptedPayload | null;
  connectedByUid: string | null;
  verifiedAt: string | null;
  expiresAt: number | null;
  messagesTotal: number | null;
  threadsTotal: number | null;
  lastError: string | null;
}

export interface InstagramVaultRecord {
  status: DetailedConnectionStatus;
  igBusinessId: string | null;
  pageId: string | null;
  username: string | null;
  accountName: string | null;
  source: 'oauth' | 'env_secret' | 'none';
  encryptedAccessToken: EncryptedPayload | null;
  connectedByUid: string | null;
  verifiedAt: string | null;
  expiresAt: number | null;
  lastError: string | null;
}

interface PendingOAuthState {
  nonceHash: string;
  actorUid: string;
  expiresAt: number;
}

export interface BufferedInstagramWebhookMessage {
  id: string;
  providerMessageId: string;
  threadId: string;
  senderIgsid: string;
  recipientId: string;
  text: string;
  direction: 'inbound' | 'outbound';
  status: 'received' | 'delivered' | 'read';
  sentOrReceivedAt: string;
  windowExpiresAt: string;
}

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 500;
const MAX_DEDUPE_KEYS = 2000;
const DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_WEBHOOK_MIDS = 4000;
const MAX_WEBHOOK_MESSAGES = 250;

export const META_STATE_COOKIE_NAME = 'motionexa_meta_oauth_nonce';

const globalVault = globalThis as typeof globalThis & {
  __motionexaVaultKey?: Buffer;
  __motionexaGmailVault?: GmailVaultRecord;
  __motionexaInstagramVault?: InstagramVaultRecord;
  __motionexaMetaOAuthStates?: Map<string, PendingOAuthState>;
  __motionexaSendDedupe?: Map<string, { providerMessageId: string; expiresAt: number }>;
  __motionexaWebhookSeenMids?: Map<string, number>;
  __motionexaWebhookInbox?: BufferedInstagramWebhookMessage[];
};

function getVaultKey(): Buffer {
  if (!globalVault.__motionexaVaultKey) {
    const secret = process.env['TOKEN_VAULT_SECRET'];
    if (secret && secret.trim().length >= 16) {
      globalVault.__motionexaVaultKey = crypto
        .createHash('sha256')
        .update(secret.trim(), 'utf8')
        .digest();
    } else {
      globalVault.__motionexaVaultKey = crypto.randomBytes(32);
    }
  }
  return globalVault.__motionexaVaultKey;
}

export function encryptSecret(plaintext: string): EncryptedPayload {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function decryptSecret(payload: EncryptedPayload | null): string | null {
  if (!payload) return null;
  try {
    const iv = Buffer.from(payload.iv, 'base64');
    const tag = Buffer.from(payload.tag, 'base64');
    const ciphertext = Buffer.from(payload.ciphertext, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getVaultKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function getPrimaryAgencyEmail(): string {
  const configured = (process.env['GMAIL_PRIMARY_EMAIL'] || 'contact.motionexa@gmail.com')
    .trim()
    .toLowerCase();
  return configured || 'contact.motionexa@gmail.com';
}

export function getGmailVault(): GmailVaultRecord {
  if (!globalVault.__motionexaGmailVault) {
    globalVault.__motionexaGmailVault = {
      status: 'NOT_CONNECTED',
      emailAddress: '',
      expectedEmail: getPrimaryAgencyEmail(),
      encryptedAccessToken: null,
      connectedByUid: null,
      verifiedAt: null,
      expiresAt: null,
      messagesTotal: null,
      threadsTotal: null,
      lastError: null,
    };
  }
  globalVault.__motionexaGmailVault.expectedEmail = getPrimaryAgencyEmail();
  return globalVault.__motionexaGmailVault;
}

export function getInstagramVault(): InstagramVaultRecord {
  if (!globalVault.__motionexaInstagramVault) {
    globalVault.__motionexaInstagramVault = {
      status: 'NOT_CONNECTED',
      igBusinessId: null,
      pageId: null,
      username: null,
      accountName: null,
      source: 'none',
      encryptedAccessToken: null,
      connectedByUid: null,
      verifiedAt: null,
      expiresAt: null,
      lastError: null,
    };
  }
  return globalVault.__motionexaInstagramVault;
}

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  return Boolean(originHeader && originHeader === getExpectedOrigin());
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

const pendingMetaStates = (globalVault.__motionexaMetaOAuthStates ??= new Map());

export function createMetaOAuthState(actorUid: string): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingMetaStates.entries()) {
    if (entry.expiresAt <= now) pendingMetaStates.delete(key);
  }
  while (pendingMetaStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingMetaStates.keys().next().value;
    if (!oldestKey) break;
    pendingMetaStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingMetaStates.set(state, {
    nonceHash: sha256Hex(nonce),
    actorUid,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeMetaOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { valid: boolean; actorUid?: string } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingMetaStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingMetaStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const match =
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
  if (!match) return { valid: false };
  return { valid: true, actorUid: entry.actorUid };
}

export function renderOAuthCallbackHtml(
  success: boolean,
  details?: { messageType?: string; username?: string; error?: string }
): string {
  const payload = success
    ? {
        type: details?.messageType || 'META_OAUTH_SUCCESS',
        username: details?.username || '',
      }
    : {
        type: details?.messageType || 'META_OAUTH_ERROR',
        error: details?.error || 'Authentication failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Instagram Professional account connected. This window will close automatically.'
    : 'Instagram authorization did not complete. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Motionexa OS — Meta Authorization</title></head>
  <body style="font-family:system-ui,sans-serif;background:#090A0C;color:#F4F5F7;padding:32px;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

// --- Duplicate Send Idempotency Guard ---
const sendDedupeMap = (globalVault.__motionexaSendDedupe ??= new Map());

export function checkDuplicateSend(idempotencyKey: string): {
  isDuplicate: boolean;
  providerMessageId?: string;
} {
  const key = idempotencyKey.trim();
  if (!key) return { isDuplicate: false };
  const now = Date.now();
  for (const [k, entry] of sendDedupeMap.entries()) {
    if (entry.expiresAt <= now) sendDedupeMap.delete(k);
  }
  const existing = sendDedupeMap.get(key);
  if (existing && existing.expiresAt > now) {
    return { isDuplicate: true, providerMessageId: existing.providerMessageId };
  }
  return { isDuplicate: false };
}

export function recordDispatchedSend(idempotencyKey: string, providerMessageId: string): void {
  const key = idempotencyKey.trim();
  if (!key) return;
  while (sendDedupeMap.size >= MAX_DEDUPE_KEYS) {
    const oldest = sendDedupeMap.keys().next().value;
    if (!oldest) break;
    sendDedupeMap.delete(oldest);
  }
  sendDedupeMap.set(key, {
    providerMessageId,
    expiresAt: Date.now() + DEDUPE_TTL_MS,
  });
}

// --- Webhook Replay Guard & Event Buffer ---
const seenWebhookMids = (globalVault.__motionexaWebhookSeenMids ??= new Map());
const webhookInbox = (globalVault.__motionexaWebhookInbox ??= []);

export function markWebhookMidIfNew(mid: string): boolean {
  const key = mid.trim();
  if (!key) return false;
  const now = Date.now();
  for (const [k, exp] of seenWebhookMids.entries()) {
    if (exp <= now) seenWebhookMids.delete(k);
  }
  if (seenWebhookMids.has(key)) return false;
  while (seenWebhookMids.size >= MAX_WEBHOOK_MIDS) {
    const oldest = seenWebhookMids.keys().next().value;
    if (!oldest) break;
    seenWebhookMids.delete(oldest);
  }
  seenWebhookMids.set(key, now + 24 * 60 * 60 * 1000);
  return true;
}

export function pushBufferedInstagramMessage(msg: BufferedInstagramWebhookMessage): void {
  const existingIdx = webhookInbox.findIndex((m) => m.providerMessageId === msg.providerMessageId);
  if (existingIdx >= 0) {
    webhookInbox[existingIdx] = { ...webhookInbox[existingIdx], ...msg };
    return;
  }
  webhookInbox.unshift(msg);
  if (webhookInbox.length > MAX_WEBHOOK_MESSAGES) {
    webhookInbox.length = MAX_WEBHOOK_MESSAGES;
  }
}

export function updateBufferedInstagramStatus(
  mid: string,
  status: 'delivered' | 'read'
): void {
  const target = webhookInbox.find((m) => m.providerMessageId === mid);
  if (target) {
    target.status = status;
  }
}

export function listBufferedInstagramMessages(): BufferedInstagramWebhookMessage[] {
  return [...webhookInbox];
}
