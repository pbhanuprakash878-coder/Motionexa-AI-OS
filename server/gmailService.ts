import crypto from 'node:crypto';
import {
  checkDuplicateSend,
  decryptSecret,
  encryptSecret,
  getGmailVault,
  getPrimaryAgencyEmail,
  recordDispatchedSend,
  type DetailedConnectionStatus,
} from './tokenVault.ts';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const UNSUBSCRIBE_INTENT_REGEX = /\b(unsubscribe|opt[\s-]?out|stop emailing|remove me from your list|do not contact)\b/i;

export interface GmailStatusSummary {
  status: DetailedConnectionStatus;
  expectedEmail: string;
  connectedEmail: string | null;
  verifiedAt: string | null;
  messagesTotal: number | null;
  threadsTotal: number | null;
  lastError: string | null;
  freeTierNote: string;
}

export interface SyncedGmailMessage {
  providerMessageId: string;
  threadId: string;
  direction: 'inbound' | 'outbound';
  fromAddress: string;
  fromName: string;
  toAddress: string;
  subject: string;
  snippet: string;
  body: string;
  sentOrReceivedAt: string;
  detectedUnsubscribe: boolean;
  labelIds: string[];
}

interface GmailProfileResponse {
  emailAddress?: string;
  messagesTotal?: number;
  threadsTotal?: number;
  historyId?: string;
}

function getSafeGmailAccessToken(): string | null {
  const vault = getGmailVault();
  if (!vault.encryptedAccessToken) return null;
  if (vault.expiresAt && vault.expiresAt <= Date.now()) {
    vault.encryptedAccessToken = null;
    vault.status = 'AUTHORIZATION_REQUIRED';
    vault.lastError = 'Gmail OAuth session expired. Re-authorize contact.motionexa@gmail.com to continue.';
    return null;
  }
  return decryptSecret(vault.encryptedAccessToken);
}

export function getGmailStatusSummary(): GmailStatusSummary {
  const vault = getGmailVault();
  // Re-check expiry passively
  if (vault.status === 'CONNECTED' && vault.expiresAt && vault.expiresAt <= Date.now()) {
    vault.encryptedAccessToken = null;
    vault.status = 'AUTHORIZATION_REQUIRED';
    vault.lastError = 'Gmail access token expired. Click Connect Gmail to re-authorize contact.motionexa@gmail.com.';
  }
  return {
    status: vault.status,
    expectedEmail: vault.expectedEmail,
    connectedEmail: vault.emailAddress || null,
    verifiedAt: vault.verifiedAt,
    messagesTotal: vault.messagesTotal,
    threadsTotal: vault.threadsTotal,
    lastError: vault.lastError,
    freeTierNote: 'Official Google Gmail API · ₹0 free tier (standard Gmail daily sending limit applies).',
  };
}

async function fetchGmailProfile(accessToken: string): Promise<{
  ok: boolean;
  httpStatus: number;
  profile?: GmailProfileResponse;
  errorText?: string;
}> {
  const res = await fetch(`${GMAIL_API_BASE}/profile`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return {
      ok: false,
      httpStatus: res.status,
      errorText: errText.slice(0, 300),
    };
  }
  const profile = (await res.json()) as GmailProfileResponse;
  return { ok: true, httpStatus: res.status, profile };
}

/**
 * Verifies a Google OAuth access token directly against Google's Gmail API,
 * enforces that the authorized mailbox matches contact.motionexa@gmail.com,
 * and stores the token encrypted server-side in memory (AES-256-GCM).
 */
export async function connectAndVerifyGmailAccount(params: {
  accessToken: string;
  actorUid: string;
}): Promise<{ ok: boolean; httpStatus: number; summary: GmailStatusSummary; message: string }> {
  const vault = getGmailVault();
  const expectedEmail = getPrimaryAgencyEmail();
  const token = params.accessToken.trim();

  if (!token || token.length < 20) {
    vault.status = 'ERROR';
    vault.lastError = 'Invalid or empty Google OAuth access token.';
    return {
      ok: false,
      httpStatus: 400,
      summary: getGmailStatusSummary(),
      message: vault.lastError,
    };
  }

  const check = await fetchGmailProfile(token);
  if (!check.ok || !check.profile?.emailAddress) {
    vault.encryptedAccessToken = null;
    vault.status = check.httpStatus === 401 || check.httpStatus === 403 ? 'AUTHORIZATION_REQUIRED' : 'ERROR';
    vault.lastError =
      check.httpStatus === 403
        ? 'Gmail API permission was not granted. Please approve both read and send permissions for contact.motionexa@gmail.com.'
        : `Gmail API verification failed (HTTP ${check.httpStatus}): ${check.errorText || 'Unable to verify mailbox.'}`;
    return {
      ok: false,
      httpStatus: check.httpStatus === 401 || check.httpStatus === 403 ? 403 : 500,
      summary: getGmailStatusSummary(),
      message: vault.lastError,
    };
  }

  const actualEmail = check.profile.emailAddress.trim().toLowerCase();
  if (actualEmail !== expectedEmail) {
    vault.encryptedAccessToken = null;
    vault.emailAddress = '';
    vault.status = 'AUTHORIZATION_REQUIRED';
    vault.lastError = `Account mismatch: you signed in with "${actualEmail}", but Motionexa OS requires the official agency mailbox "${expectedEmail}". Please reconnect and select ${expectedEmail}.`;
    return {
      ok: false,
      httpStatus: 403,
      summary: getGmailStatusSummary(),
      message: vault.lastError,
    };
  }

  vault.encryptedAccessToken = encryptSecret(token);
  vault.emailAddress = actualEmail;
  vault.connectedByUid = params.actorUid;
  vault.verifiedAt = new Date().toISOString();
  // Google OAuth access tokens typically live 3600s; track 55m safe window
  vault.expiresAt = Date.now() + 55 * 60 * 1000;
  vault.messagesTotal = Number(check.profile.messagesTotal ?? 0);
  vault.threadsTotal = Number(check.profile.threadsTotal ?? 0);
  vault.status = 'CONNECTED';
  vault.lastError = null;

  return {
    ok: true,
    httpStatus: 200,
    summary: getGmailStatusSummary(),
    message: `Connected and verified ${actualEmail} via Google Gmail API (${vault.messagesTotal} messages, ${vault.threadsTotal} threads).`,
  };
}

/**
 * Live Gmail API health check. Never reports CONNECTED unless GET /gmail/v1/users/me/profile succeeds.
 */
export async function testLiveGmailConnection(): Promise<{
  ok: boolean;
  httpStatus: number;
  summary: GmailStatusSummary;
  message: string;
}> {
  const vault = getGmailVault();
  const token = getSafeGmailAccessToken();

  if (!token) {
    if (vault.status !== 'DISCONNECTED' && vault.status !== 'AUTHORIZATION_REQUIRED') {
      vault.status = 'NOT_CONNECTED';
    }
    return {
      ok: false,
      httpStatus: 400,
      summary: getGmailStatusSummary(),
      message:
        vault.lastError ||
        `Gmail is ${vault.status.replace('_', ' ')}. Authorize ${vault.expectedEmail} to connect.`,
    };
  }

  const check = await fetchGmailProfile(token);
  if (!check.ok || !check.profile?.emailAddress) {
    if (check.httpStatus === 401 || check.httpStatus === 403) {
      vault.encryptedAccessToken = null;
      vault.status = 'AUTHORIZATION_REQUIRED';
      vault.lastError = `Gmail authorization expired or revoked (HTTP ${check.httpStatus}). Reconnect ${vault.expectedEmail}.`;
    } else {
      vault.status = 'ERROR';
      vault.lastError = `Live Gmail API test failed (HTTP ${check.httpStatus}): ${check.errorText || 'Unknown error'}`;
    }
    return {
      ok: false,
      httpStatus: check.httpStatus === 401 ? 401 : 500,
      summary: getGmailStatusSummary(),
      message: vault.lastError,
    };
  }

  const actualEmail = check.profile.emailAddress.trim().toLowerCase();
  if (actualEmail !== vault.expectedEmail) {
    vault.encryptedAccessToken = null;
    vault.status = 'AUTHORIZATION_REQUIRED';
    vault.lastError = `Connected mailbox "${actualEmail}" does not match required "${vault.expectedEmail}".`;
    return {
      ok: false,
      httpStatus: 403,
      summary: getGmailStatusSummary(),
      message: vault.lastError,
    };
  }

  vault.status = 'CONNECTED';
  vault.verifiedAt = new Date().toISOString();
  vault.messagesTotal = Number(check.profile.messagesTotal ?? 0);
  vault.threadsTotal = Number(check.profile.threadsTotal ?? 0);
  vault.lastError = null;

  return {
    ok: true,
    httpStatus: 200,
    summary: getGmailStatusSummary(),
    message: `Live Gmail API test succeeded for ${actualEmail} (${vault.messagesTotal} messages, ${vault.threadsTotal} threads).`,
  };
}

export function disconnectGmailAccount(): GmailStatusSummary {
  const vault = getGmailVault();
  vault.encryptedAccessToken = null;
  vault.emailAddress = '';
  vault.connectedByUid = null;
  vault.verifiedAt = null;
  vault.expiresAt = null;
  vault.messagesTotal = null;
  vault.threadsTotal = null;
  vault.status = 'DISCONNECTED';
  vault.lastError = null;
  return getGmailStatusSummary();
}

function sanitizeHeaderValue(val: string): string {
  return val.replace(/[\r\n]+/g, ' ').trim();
}

function encodeMimeSubject(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  // RFC 2047 UTF-8 encoding if non-ASCII characters exist
  if (/[^\x20-\x7E]/.test(clean)) {
    return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
  }
  return clean;
}

function toBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function isValidEmailAddress(email: string): boolean {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email.trim());
}

/**
 * Sends a CEO-approved email through the connected contact.motionexa@gmail.com Gmail account.
 * Enforces: suppression list check, duplicate send guard, valid email format, and RFC 2822 headers.
 */
export async function sendApprovedGmailEmail(params: {
  to: string;
  subject: string;
  textBody: string;
  threadId?: string;
  inReplyToMessageId?: string;
  idempotencyKey?: string;
  suppressed?: boolean;
}): Promise<{
  dispatched: boolean;
  duplicateBlocked?: boolean;
  providerMessageId?: string;
  threadId?: string;
  fromAddress?: string;
  sentAt?: string;
  message: string;
}> {
  if (params.suppressed) {
    return {
      dispatched: false,
      message: 'Blocked: Recipient is on the suppression / unsubscribe list. No email was sent.',
    };
  }

  const recipient = sanitizeHeaderValue(params.to).toLowerCase();
  if (!isValidEmailAddress(recipient)) {
    return {
      dispatched: false,
      message: `Blocked: Invalid recipient email address "${recipient || '(empty)'}".`,
    };
  }

  const decodeHtmlEntities = (text: string): string =>
    text
      .replace(/&amp;/gi, '&')
      .replace(/&#39;|&apos;|&#x27;/gi, "'")
      .replace(/&quot;/gi, '"')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&nbsp;/gi, ' ');

  const isRealGmailThreadId = (value?: string): boolean => {
    const trimmed = (value || '').trim();
    // Gmail API thread IDs are hexadecimal strings (typically 16 chars), never local keys like "auto_thread_..."
    return /^[0-9a-f]{12,32}$/i.test(trimmed);
  };

  const subject = sanitizeHeaderValue(decodeHtmlEntities(params.subject || 'Motionexa Agency'));
  const body = decodeHtmlEntities(params.textBody).trim();
  if (!body) {
    return {
      dispatched: false,
      message: 'Blocked: Email message body cannot be empty.',
    };
  }

  const dedupeKey =
    params.idempotencyKey?.trim() ||
    `gmail:${recipient}:${crypto.createHash('sha256').update(`${subject}\n${body}`).digest('hex').slice(0, 16)}`;

  const duplicate = checkDuplicateSend(dedupeKey);
  if (duplicate.isDuplicate) {
    return {
      dispatched: false,
      duplicateBlocked: true,
      providerMessageId: duplicate.providerMessageId,
      message: `Duplicate send prevented: this email was already dispatched (Gmail ID: ${duplicate.providerMessageId}).`,
    };
  }

  const vault = getGmailVault();
  const token = getSafeGmailAccessToken();
  if (!token || vault.status !== 'CONNECTED' || vault.emailAddress !== vault.expectedEmail) {
    return {
      dispatched: false,
      message: `Gmail (${vault.expectedEmail}) is ${vault.status.replace('_', ' ')}. Connect and test ${vault.expectedEmail} in Settings → External Service Connections before sending.`,
    };
  }

  const footer = `\n\n---\nMotionexa Agency · ${vault.emailAddress}\nReply "unsubscribe" to opt out of future emails.`;
  const fullBody = body.toLowerCase().includes('unsubscribe') ? body : `${body}${footer}`;

  const headers: string[] = [
    `From: Motionexa Agency <${vault.emailAddress}>`,
    `To: ${recipient}`,
    `Reply-To: ${vault.emailAddress}`,
    `Subject: ${encodeMimeSubject(subject)}`,
    `List-Unsubscribe: <mailto:${vault.emailAddress}?subject=unsubscribe>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ];

  if (params.inReplyToMessageId && params.inReplyToMessageId.trim()) {
    const refId = sanitizeHeaderValue(params.inReplyToMessageId);
    headers.push(`In-Reply-To: ${refId}`);
    headers.push(`References: ${refId}`);
  }

  const rawMime = `${headers.join('\r\n')}\r\n\r\n${fullBody}`;
  const requestBody: Record<string, string> = {
    raw: toBase64Url(rawMime),
  };
  if (isRealGmailThreadId(params.threadId)) {
    requestBody.threadId = params.threadId!.trim();
  }

  const postToGmail = (payload: Record<string, string>) =>
    fetch(`${GMAIL_API_BASE}/messages/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

  let res = await postToGmail(requestBody);

  // Graceful recovery: if a previously stored threadId is rejected by Gmail (e.g. stale/deleted thread), retry cleanly as a new thread
  if (res.status === 400 && requestBody.threadId) {
    const errText = await res.text().catch(() => '');
    if (/invalid thread_id|not found|invalidArgument/i.test(errText)) {
      delete requestBody.threadId;
      res = await postToGmail(requestBody);
    } else {
      throw new Error(`Gmail API rejected message (400): ${errText.slice(0, 220)}`);
    }
  }

  if (res.status === 401 || res.status === 403) {
    vault.encryptedAccessToken = null;
    vault.status = 'AUTHORIZATION_REQUIRED';
    vault.lastError = `Gmail send authorization expired or missing gmail.send permission (HTTP ${res.status}). Reconnect ${vault.expectedEmail}.`;
    return {
      dispatched: false,
      message: vault.lastError,
    };
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gmail API rejected message (${res.status}): ${errText.slice(0, 220)}`);
  }

  const json = (await res.json()) as { id?: string; threadId?: string };
  if (!json.id) {
    throw new Error('Gmail API did not return a confirmed message ID.');
  }

  recordDispatchedSend(dedupeKey, json.id);
  const sentAt = new Date().toISOString();

  return {
    dispatched: true,
    providerMessageId: json.id,
    threadId: json.threadId || json.id,
    fromAddress: vault.emailAddress,
    sentAt,
    message: `Email confirmed sent from ${vault.emailAddress} via Gmail API (Message ID: ${json.id}).`,
  };
}

/**
 * Sends a real verification test email from contact.motionexa@gmail.com via Google Gmail API.
 * Confirms live OAuth session, gmail.send scope, and actual Gmail submission message ID.
 */
export async function sendGmailTestEmail(params: {
  targetEmail?: string;
  actorName?: string;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  providerMessageId?: string;
  threadId?: string;
  fromAddress?: string;
  toAddress: string;
  sentAt?: string;
  message: string;
  summary: GmailStatusSummary;
}> {
  const vault = getGmailVault();
  const recipient = sanitizeHeaderValue(params.targetEmail || vault.expectedEmail).toLowerCase();
  if (!isValidEmailAddress(recipient)) {
    return {
      ok: false,
      httpStatus: 400,
      toAddress: recipient,
      message: `Invalid test recipient email "${recipient}".`,
      summary: getGmailStatusSummary(),
    };
  }

  const nowIso = new Date().toISOString();
  try {
    const res = await sendApprovedGmailEmail({
      to: recipient,
      subject: `Motionexa OS Live Gmail Verification (${nowIso.slice(0, 16).replace('T', ' ')} UTC)`,
      textBody: `Hello ${params.actorName || 'CEO'},\n\nThis is a live verification test email sent automatically from Motionexa OS via the official Google Gmail API (${vault.expectedEmail}).\n\nConfirmed capabilities:\n- OAuth 2.0 connection verified\n- gmail.send permission active\n- Instant automatic lead outreach & reply sync ready\n\nTimestamp: ${nowIso}\n\nBest,\nMotionexa OS Automation Engine\n${vault.expectedEmail}\n\n(Reply "unsubscribe" to test opt-out detection.)`,
      idempotencyKey: `gmail_test_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      suppressed: false,
    });

    if (!res.dispatched) {
      return {
        ok: false,
        httpStatus: 400,
        toAddress: recipient,
        message: res.message,
        summary: getGmailStatusSummary(),
      };
    }

    return {
      ok: true,
      httpStatus: 200,
      providerMessageId: res.providerMessageId,
      threadId: res.threadId,
      fromAddress: res.fromAddress,
      toAddress: recipient,
      sentAt: res.sentAt || nowIso,
      message: `Live Gmail test email confirmed sent to ${recipient} (Gmail Message ID: ${res.providerMessageId}).`,
      summary: getGmailStatusSummary(),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gmail test email failed.';
    return {
      ok: false,
      httpStatus: 500,
      toAddress: recipient,
      message: msg,
      summary: getGmailStatusSummary(),
    };
  }
}

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailMessagePart[];
}

interface GmailMessageDetail {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: {
    headers?: Array<{ name?: string; value?: string }>;
    mimeType?: string;
    body?: { data?: string };
    parts?: GmailMessagePart[];
  };
}

function decodeBase64UrlText(data: string | undefined): string {
  if (!data) return '';
  try {
    const padded = data.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
  } catch {
    return '';
  }
}

function extractPlainTextFromPayload(payload?: GmailMessageDetail['payload']): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64UrlText(payload.body.data);
  }
  const walk = (parts?: GmailMessagePart[]): string => {
    if (!parts) return '';
    for (const part of parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        return decodeBase64UrlText(part.body.data);
      }
      if (part.parts) {
        const nested = walk(part.parts);
        if (nested) return nested;
      }
    }
    for (const part of parts) {
      if (part.mimeType === 'text/html' && part.body?.data) {
        return decodeBase64UrlText(part.body.data)
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      }
    }
    return '';
  };
  const extracted = walk(payload.parts);
  if (extracted) return extracted;
  if (payload.body?.data) {
    return decodeBase64UrlText(payload.body.data)
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return '';
}

function parseAddressHeader(raw: string): { email: string; name: string } {
  const match = raw.match(/^(.*?)\s*<([^<>]+@[^<>]+)>/);
  if (match) {
    return {
      name: match[1].replace(/^["']|["']$/g, '').trim(),
      email: match[2].trim().toLowerCase(),
    };
  }
  const emailMatch = raw.match(/[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+/);
  return {
    name: '',
    email: emailMatch ? emailMatch[0].trim().toLowerCase() : raw.trim().toLowerCase(),
  };
}

/**
 * Fetches recent inbox & sent messages from contact.motionexa@gmail.com via Google Gmail API.
 */
export async function syncRecentGmailMessages(maxResults = 20): Promise<{
  ok: boolean;
  httpStatus: number;
  messages: SyncedGmailMessage[];
  summary: GmailStatusSummary;
  error?: string;
}> {
  const vault = getGmailVault();
  const token = getSafeGmailAccessToken();

  if (!token || vault.status !== 'CONNECTED') {
    return {
      ok: false,
      httpStatus: 400,
      messages: [],
      summary: getGmailStatusSummary(),
      error: `Gmail (${vault.expectedEmail}) is not connected. Authorize and test connection first.`,
    };
  }

  const safeLimit = Math.max(1, Math.min(35, Math.floor(maxResults)));
  const listUrl = `${GMAIL_API_BASE}/messages?maxResults=${safeLimit}&q=${encodeURIComponent('-in:spam -in:trash')}`;
  const listRes = await fetch(listUrl, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });

  if (listRes.status === 401 || listRes.status === 403) {
    vault.encryptedAccessToken = null;
    vault.status = 'AUTHORIZATION_REQUIRED';
    vault.lastError = `Gmail read authorization expired (HTTP ${listRes.status}). Reconnect ${vault.expectedEmail}.`;
    return {
      ok: false,
      httpStatus: listRes.status,
      messages: [],
      summary: getGmailStatusSummary(),
      error: vault.lastError,
    };
  }

  if (!listRes.ok) {
    const errText = await listRes.text().catch(() => '');
    return {
      ok: false,
      httpStatus: 500,
      messages: [],
      summary: getGmailStatusSummary(),
      error: `Gmail message list failed (${listRes.status}): ${errText.slice(0, 200)}`,
    };
  }

  const listJson = (await listRes.json()) as { messages?: Array<{ id: string; threadId: string }> };
  const stubs = (listJson.messages || []).slice(0, safeLimit);

  const detailed = await Promise.all(
    stubs.map(async (stub): Promise<SyncedGmailMessage | null> => {
      try {
        const msgRes = await fetch(
          `${GMAIL_API_BASE}/messages/${encodeURIComponent(stub.id)}?format=full`,
          { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
        );
        if (!msgRes.ok) return null;
        const msg = (await msgRes.json()) as GmailMessageDetail;
        const hdrs = msg.payload?.headers || [];
        const getHeader = (name: string) =>
          hdrs.find((h) => (h.name || '').toLowerCase() === name.toLowerCase())?.value || '';

        const fromParsed = parseAddressHeader(getHeader('From'));
        const toParsed = parseAddressHeader(getHeader('To'));
        const subject = getHeader('Subject') || '(No Subject)';
        const labelIds = Array.isArray(msg.labelIds) ? msg.labelIds : [];
        const isOutbound =
          fromParsed.email === vault.emailAddress ||
          (labelIds.includes('SENT') && fromParsed.email === vault.expectedEmail);
        const bodyText = (extractPlainTextFromPayload(msg.payload) || msg.snippet || '').trim().slice(0, 3800);
        const tsMs = Number(msg.internalDate || Date.now());
        const sentOrReceivedAt = Number.isFinite(tsMs)
          ? new Date(tsMs).toISOString()
          : new Date().toISOString();

        return {
          providerMessageId: msg.id || stub.id,
          threadId: msg.threadId || stub.threadId || stub.id,
          direction: isOutbound ? 'outbound' : 'inbound',
          fromAddress: fromParsed.email || vault.emailAddress,
          fromName: fromParsed.name || fromParsed.email.split('@')[0] || 'Contact',
          toAddress: toParsed.email || vault.emailAddress,
          subject: subject.slice(0, 230),
          snippet: (msg.snippet || bodyText.slice(0, 180)).trim(),
          body: bodyText || msg.snippet || '',
          sentOrReceivedAt,
          detectedUnsubscribe: !isOutbound && UNSUBSCRIBE_INTENT_REGEX.test(`${subject}\n${bodyText}`),
          labelIds,
        };
      } catch {
        return null;
      }
    })
  );

  const messages = detailed.filter((m): m is SyncedGmailMessage => m !== null);
  return {
    ok: true,
    httpStatus: 200,
    messages,
    summary: getGmailStatusSummary(),
  };
}
