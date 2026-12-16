import crypto from 'node:crypto';
import {
  checkDuplicateSend,
  consumeMetaOAuthState,
  createMetaOAuthState,
  decryptSecret,
  encryptSecret,
  getAppUrl,
  getInstagramVault,
  listBufferedInstagramMessages,
  markWebhookMidIfNew,
  pushBufferedInstagramMessage,
  recordDispatchedSend,
  updateBufferedInstagramStatus,
  type BufferedInstagramWebhookMessage,
  type DetailedConnectionStatus,
} from './tokenVault.ts';

const META_GRAPH_VERSION = 'v21.0';
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const META_OAUTH_DIALOG = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`;
const META_SCOPES = [
  'instagram_basic',
  'instagram_manage_messages',
  'pages_show_list',
  'pages_messaging',
  'pages_read_engagement',
].join(',');

const DEFAULT_PRIMARY_INSTAGRAM_HANDLE = 'motionexa.media';

export function getExpectedInstagramHandle(): string {
  const raw = (process.env['INSTAGRAM_PRIMARY_HANDLE'] || DEFAULT_PRIMARY_INSTAGRAM_HANDLE)
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  return raw || DEFAULT_PRIMARY_INSTAGRAM_HANDLE;
}

export interface InstagramStatusSummary {
  status: DetailedConnectionStatus;
  expectedHandle: string;
  igBusinessId: string | null;
  pageId: string | null;
  username: string | null;
  accountName: string | null;
  source: 'oauth' | 'env_secret' | 'none';
  oauthConfigured: boolean;
  webhookVerifyConfigured: boolean;
  webhookSignatureConfigured: boolean;
  callbackUrl: string;
  webhookUrl: string;
  verifiedAt: string | null;
  lastError: string | null;
  freeTierNote: string;
  appReviewNote: string;
}

export interface SyncedInstagramMessage {
  providerMessageId: string;
  threadId: string;
  direction: 'inbound' | 'outbound';
  fromAddress: string;
  recipientName: string;
  toAddress: string;
  body: string;
  status: 'received' | 'sent' | 'delivered';
  sentOrReceivedAt: string;
  windowExpiresAt: string;
}

export function getMetaOAuthRedirectUri(): string {
  return `${getAppUrl()}/auth/meta/callback`;
}

export function getMetaWebhookCallbackUrl(): string {
  return `${getAppUrl()}/api/webhooks/instagram`;
}

function getEffectiveInstagramCredentials(): {
  accessToken: string | null;
  igBusinessId: string | null;
  pageId: string | null;
  source: 'oauth' | 'env_secret' | 'none';
} {
  const vault = getInstagramVault();
  const vaultToken = decryptSecret(vault.encryptedAccessToken);
  if (vaultToken && vault.igBusinessId) {
    if (vault.expiresAt && vault.expiresAt <= Date.now()) {
      vault.encryptedAccessToken = null;
      vault.status = 'AUTHORIZATION_REQUIRED';
      vault.lastError = 'Meta OAuth access token expired. Re-authorize your Instagram Professional account.';
    } else {
      return {
        accessToken: vaultToken,
        igBusinessId: vault.igBusinessId,
        pageId: vault.pageId,
        source: 'oauth',
      };
    }
  }

  const envToken = (process.env['META_ACCESS_TOKEN'] || '').trim();
  const envIgId = (process.env['META_IG_BUSINESS_ID'] || '').trim();
  if (envToken && envIgId && vault.status !== 'DISCONNECTED') {
    return {
      accessToken: envToken,
      igBusinessId: envIgId,
      pageId: vault.pageId,
      source: 'env_secret',
    };
  }

  return { accessToken: null, igBusinessId: null, pageId: null, source: 'none' };
}

export function getInstagramStatusSummary(): InstagramStatusSummary {
  const vault = getInstagramVault();
  const oauthConfigured = Boolean(
    process.env['META_APP_ID']?.trim() && process.env['META_APP_SECRET']?.trim()
  );
  const webhookVerifyConfigured = Boolean(process.env['META_WEBHOOK_VERIFY_TOKEN']?.trim());
  const webhookSignatureConfigured = Boolean(process.env['META_APP_SECRET']?.trim());

  let status = vault.status;
  // Never falsely report CONNECTED if credentials disappeared or haven't passed live verification
  if (status === 'CONNECTED' && !getEffectiveInstagramCredentials().accessToken) {
    status = 'AUTHORIZATION_REQUIRED';
    vault.status = status;
  } else if (
    status === 'NOT_CONNECTED' &&
    (oauthConfigured || Boolean(process.env['META_ACCESS_TOKEN'] && process.env['META_IG_BUSINESS_ID']))
  ) {
    status = 'AUTHORIZATION_REQUIRED';
  }

  return {
    status,
    expectedHandle: `@${getExpectedInstagramHandle()}`,
    igBusinessId: vault.igBusinessId || process.env['META_IG_BUSINESS_ID']?.trim() || null,
    pageId: vault.pageId,
    username: vault.username,
    accountName: vault.accountName,
    source: vault.source,
    oauthConfigured,
    webhookVerifyConfigured,
    webhookSignatureConfigured,
    callbackUrl: getMetaOAuthRedirectUri(),
    webhookUrl: getMetaWebhookCallbackUrl(),
    verifiedAt: vault.verifiedAt,
    lastError: vault.lastError,
    freeTierNote:
      'Official Meta Instagram Messaging API · ₹0 Meta Developer App (no unofficial bots or scraping).',
    appReviewNote:
      'Development Mode works immediately for app testers/admins; public external messaging requires free Meta App Review for instagram_manage_messages and pages_messaging and obeys the 24-hour customer reply window.',
  };
}

export function buildMetaOAuthAuthorizationUrl(actorUid: string): {
  ok: boolean;
  url?: string;
  nonce?: string;
  error?: string;
} {
  const appId = (process.env['META_APP_ID'] || '').trim();
  const appSecret = (process.env['META_APP_SECRET'] || '').trim();
  if (!appId || !appSecret) {
    return {
      ok: false,
      error:
        'META_APP_ID and META_APP_SECRET are not configured yet. Add them in AI Studio Settings → Secrets first (₹0 Meta Developer App).',
    };
  }

  const { state, nonce } = createMetaOAuthState(actorUid);
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: getMetaOAuthRedirectUri(),
    response_type: 'code',
    scope: META_SCOPES,
    state,
  });

  return {
    ok: true,
    url: `${META_OAUTH_DIALOG}?${params.toString()}`,
    nonce,
  };
}

interface MetaPageAccount {
  id: string;
  name?: string;
  access_token?: string;
  instagram_business_account?: {
    id: string;
    username?: string;
    name?: string;
  };
}

/**
 * Completes official Meta OAuth authorization code exchange, discovers the connected
 * Instagram Professional account via Graph API, encrypts the Page/IG token server-side,
 * and marks CONNECTED only after live verification succeeds.
 */
export async function completeMetaOAuthCallback(params: {
  code?: string;
  state?: string;
  stateNonce?: string;
  error?: string;
}): Promise<{ ok: boolean; httpStatus: number; username?: string; error?: string }> {
  const vault = getInstagramVault();
  if (params.error) {
    vault.status = 'AUTHORIZATION_REQUIRED';
    vault.lastError = `Meta authorization declined: ${params.error}`;
    return { ok: false, httpStatus: 400, error: vault.lastError };
  }

  const stateCheck = consumeMetaOAuthState(params.state, params.stateNonce);
  if (!params.code || !stateCheck.valid || !stateCheck.actorUid) {
    return {
      ok: false,
      httpStatus: 400,
      error: 'Invalid or expired Meta OAuth state. Please start authorization again from Motionexa OS.',
    };
  }

  const appId = (process.env['META_APP_ID'] || '').trim();
  const appSecret = (process.env['META_APP_SECRET'] || '').trim();
  if (!appId || !appSecret) {
    vault.status = 'ERROR';
    vault.lastError = 'META_APP_ID or META_APP_SECRET missing on server.';
    return { ok: false, httpStatus: 500, error: vault.lastError };
  }

  try {
    // 1. Exchange authorization code for short-lived user token
    const tokenParams = new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: getMetaOAuthRedirectUri(),
      code: params.code,
    });
    const tokenRes = await fetch(`${META_GRAPH_BASE}/oauth/access_token?${tokenParams.toString()}`);
    const tokenData = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error?: { message?: string };
    };
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error?.message || `Meta token exchange failed (${tokenRes.status}).`);
    }

    // 2. Exchange for 60-day long-lived user access token (best-effort; falls back to short-lived if unavailable)
    let activeUserToken = tokenData.access_token;
    let expiresInSec = 3600;
    try {
      const longParams = new URLSearchParams({
        grant_type: 'fb_exchange_token',
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: tokenData.access_token,
      });
      const longRes = await fetch(`${META_GRAPH_BASE}/oauth/access_token?${longParams.toString()}`);
      const longData = (await longRes.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
      };
      if (longRes.ok && longData.access_token) {
        activeUserToken = longData.access_token;
        expiresInSec = Number(longData.expires_in || 50 * 24 * 3600);
      }
    } catch {
      // keep short-lived token
    }

    // 3. Discover Facebook Page linked to an Instagram Professional Account
    const accountsRes = await fetch(
      `${META_GRAPH_BASE}/me/accounts?fields=${encodeURIComponent(
        'id,name,access_token,instagram_business_account{id,username,name}'
      )}`,
      { headers: { Authorization: `Bearer ${activeUserToken}` } }
    );
    const accountsJson = (await accountsRes.json().catch(() => ({}))) as {
      data?: MetaPageAccount[];
      error?: { message?: string };
    };
    if (!accountsRes.ok) {
      throw new Error(accountsJson.error?.message || `Unable to fetch Meta Pages (${accountsRes.status}).`);
    }

    const expectedHandle = getExpectedInstagramHandle();
    const pagesWithIg = (accountsJson.data || []).filter(
      (page) => page.instagram_business_account?.id && page.access_token
    );

    if (pagesWithIg.length === 0) {
      vault.status = 'ERROR';
      vault.lastError = `No Instagram Professional (Business/Creator) account linked to a Facebook Page was found on this Meta account. Link @${expectedHandle} to your Facebook Page first.`;
      return { ok: false, httpStatus: 400, error: vault.lastError };
    }

    const matchingPage = pagesWithIg.find(
      (page) =>
        (page.instagram_business_account?.username || '').trim().replace(/^@+/, '').toLowerCase() ===
        expectedHandle
    );

    if (!matchingPage || !matchingPage.instagram_business_account?.id || !matchingPage.access_token) {
      const foundHandles = pagesWithIg
        .map((p) => (p.instagram_business_account?.username ? `@${p.instagram_business_account.username}` : p.instagram_business_account?.id))
        .filter(Boolean)
        .join(', ');
      vault.status = 'ERROR';
      vault.lastError = `Connected Meta account did not include @${expectedHandle} (found: ${foundHandles || 'none'}). Link @${expectedHandle} as an Instagram Professional account to your Facebook Page and authorize again.`;
      return { ok: false, httpStatus: 403, error: vault.lastError };
    }

    const igAccount = matchingPage.instagram_business_account;
    vault.encryptedAccessToken = encryptSecret(matchingPage.access_token);
    vault.igBusinessId = igAccount.id;
    vault.pageId = matchingPage.id;
    vault.username = igAccount.username || expectedHandle;
    vault.accountName = igAccount.name || matchingPage.name || null;
    vault.source = 'oauth';
    vault.connectedByUid = stateCheck.actorUid;
    vault.expiresAt = Date.now() + expiresInSec * 1000;
    vault.verifiedAt = new Date().toISOString();
    vault.status = 'CONNECTED';
    vault.lastError = null;

    return {
      ok: true,
      httpStatus: 200,
      username: vault.username || vault.accountName || vault.igBusinessId,
    };
  } catch (err) {
    vault.status = 'ERROR';
    vault.lastError = err instanceof Error ? err.message : 'Meta OAuth verification failed.';
    return { ok: false, httpStatus: 500, error: vault.lastError };
  }
}

/**
 * Live Meta Graph API test. Never claims CONNECTED until GET /{igBusinessId} succeeds.
 */
export async function testLiveInstagramConnection(): Promise<{
  ok: boolean;
  httpStatus: number;
  summary: InstagramStatusSummary;
  message: string;
}> {
  const vault = getInstagramVault();
  const creds = getEffectiveInstagramCredentials();

  if (!creds.accessToken || !creds.igBusinessId) {
    const oauthConfigured = Boolean(process.env['META_APP_ID'] && process.env['META_APP_SECRET']);
    if (vault.status !== 'DISCONNECTED') {
      vault.status = oauthConfigured ? 'AUTHORIZATION_REQUIRED' : 'NOT_CONNECTED';
    }
    return {
      ok: false,
      httpStatus: 400,
      summary: getInstagramStatusSummary(),
      message: oauthConfigured
        ? 'Meta App credentials detected, but authorization is required. Click Connect Instagram Professional Account to authorize.'
        : 'Instagram Messaging API is Not Connected. Add META_APP_ID, META_APP_SECRET, and META_WEBHOOK_VERIFY_TOKEN (or META_ACCESS_TOKEN + META_IG_BUSINESS_ID) in Settings → Secrets.',
    };
  }

  try {
    const res = await fetch(
      `${META_GRAPH_BASE}/${encodeURIComponent(creds.igBusinessId)}?fields=id,username,name`,
      {
        headers: {
          Authorization: `Bearer ${creds.accessToken}`,
          Accept: 'application/json',
        },
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      username?: string;
      name?: string;
      error?: { message?: string; code?: number };
    };

    if (!res.ok || !json.id) {
      const isAuthErr = res.status === 401 || res.status === 403 || json.error?.code === 190;
      vault.status = isAuthErr ? 'AUTHORIZATION_REQUIRED' : 'ERROR';
      vault.lastError =
        json.error?.message || `Meta Graph API returned HTTP ${res.status}.`;
      return {
        ok: false,
        httpStatus: isAuthErr ? 401 : 500,
        summary: getInstagramStatusSummary(),
        message: `Live Instagram API test failed: ${vault.lastError}`,
      };
    }

    const expectedHandle = getExpectedInstagramHandle();
    const returnedHandle = (json.username || '').trim().replace(/^@+/, '').toLowerCase();
    if (returnedHandle && returnedHandle !== expectedHandle) {
      vault.status = 'ERROR';
      vault.lastError = `Token belongs to @${returnedHandle}, but Motionexa OS is locked to @${expectedHandle}. Connect the Meta Page linked to @${expectedHandle}.`;
      return {
        ok: false,
        httpStatus: 403,
        summary: getInstagramStatusSummary(),
        message: vault.lastError,
      };
    }

    vault.status = 'CONNECTED';
    vault.igBusinessId = json.id;
    vault.username = json.username || vault.username || expectedHandle;
    vault.accountName = json.name || vault.accountName;
    vault.source = creds.source;
    vault.verifiedAt = new Date().toISOString();
    vault.lastError = null;

    return {
      ok: true,
      httpStatus: 200,
      summary: getInstagramStatusSummary(),
      message: `Live Meta Graph API test succeeded for @${vault.username || json.id} (IG Business ID: ${json.id}).`,
    };
  } catch (err) {
    vault.status = 'ERROR';
    vault.lastError = err instanceof Error ? err.message : 'Network error calling Meta Graph API.';
    return {
      ok: false,
      httpStatus: 500,
      summary: getInstagramStatusSummary(),
      message: `Live Instagram API test failed: ${vault.lastError}`,
    };
  }
}

export function disconnectInstagramAccount(): InstagramStatusSummary {
  const vault = getInstagramVault();
  vault.encryptedAccessToken = null;
  vault.igBusinessId = null;
  vault.pageId = null;
  vault.username = null;
  vault.accountName = null;
  vault.source = 'none';
  vault.connectedByUid = null;
  vault.verifiedAt = null;
  vault.expiresAt = null;
  vault.status = 'DISCONNECTED';
  vault.lastError = null;
  return getInstagramStatusSummary();
}

// --- Meta Webhook Challenge & HMAC-SHA256 Signature Validation ---

export function verifyMetaWebhookChallenge(params: {
  mode?: string;
  verifyToken?: string;
  challenge?: string;
}): { ok: boolean; status: number; body: string } {
  const expectedToken = (process.env['META_WEBHOOK_VERIFY_TOKEN'] || '').trim();
  if (!expectedToken) {
    return {
      ok: false,
      status: 503,
      body: 'META_WEBHOOK_VERIFY_TOKEN is not configured on the server.',
    };
  }
  if (params.mode !== 'subscribe' || !params.verifyToken || !params.challenge) {
    return { ok: false, status: 403, body: 'Forbidden' };
  }

  const a = Buffer.from(expectedToken, 'utf8');
  const b = Buffer.from(params.verifyToken, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 403, body: 'Invalid verify token' };
  }

  return { ok: true, status: 200, body: params.challenge };
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined
): { configured: boolean; valid: boolean; reason: string } {
  const appSecret = (process.env['META_APP_SECRET'] || '').trim();
  if (!appSecret) {
    return {
      configured: false,
      valid: false,
      reason: 'META_APP_SECRET is not configured on the server.',
    };
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return {
      configured: true,
      valid: false,
      reason: 'Missing or malformed X-Hub-Signature-256 header.',
    };
  }

  const receivedHex = signatureHeader.slice('sha256='.length).trim();
  if (!/^[a-f0-9]{64}$/i.test(receivedHex)) {
    return {
      configured: true,
      valid: false,
      reason: 'Malformed SHA-256 signature digest.',
    };
  }

  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(receivedHex, 'hex');
  const matches =
    expectedBuf.length === receivedBuf.length && crypto.timingSafeEqual(expectedBuf, receivedBuf);

  return {
    configured: true,
    valid: matches,
    reason: matches
      ? 'Verified Meta X-Hub-Signature-256 webhook signature.'
      : 'Invalid Meta X-Hub-Signature-256 signature.',
  };
}

interface MetaWebhookEntry {
  id?: string;
  time?: number;
  messaging?: Array<{
    sender?: { id?: string };
    recipient?: { id?: string };
    timestamp?: number;
    message?: { mid?: string; text?: string; is_echo?: boolean };
    delivery?: { mids?: string[] };
    read?: { watermark?: number };
  }>;
}

export function processInstagramWebhookPayload(payload: {
  object?: string;
  entry?: MetaWebhookEntry[];
}): { accepted: number; duplicatesSkipped: number; statusUpdates: number } {
  if (payload.object !== 'instagram' && payload.object !== 'page') {
    return { accepted: 0, duplicatesSkipped: 0, statusUpdates: 0 };
  }

  let accepted = 0;
  let duplicatesSkipped = 0;
  let statusUpdates = 0;

  for (const entry of payload.entry || []) {
    for (const event of entry.messaging || []) {
      if (event.delivery?.mids) {
        for (const mid of event.delivery.mids) {
          updateBufferedInstagramStatus(mid, 'delivered');
          statusUpdates += 1;
        }
        continue;
      }

      if (event.message?.mid && event.sender?.id && event.recipient?.id) {
        const mid = String(event.message.mid).trim();
        if (!markWebhookMidIfNew(mid)) {
          duplicatesSkipped += 1;
          continue;
        }

        const tsMs =
          typeof event.timestamp === 'number'
            ? event.timestamp > 1e12
              ? event.timestamp
              : event.timestamp * 1000
            : Date.now();
        const sentOrReceivedAt = new Date(tsMs).toISOString();
        const isEcho = Boolean(event.message.is_echo);
        // Official Meta 24-hour standard messaging window from last customer inbound message
        const windowExpiresAt = isEcho
          ? ''
          : new Date(tsMs + 24 * 60 * 60 * 1000).toISOString();

        const buffered: BufferedInstagramWebhookMessage = {
          id: `ig_${mid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)}`,
          providerMessageId: mid,
          threadId: isEcho ? String(event.recipient.id) : String(event.sender.id),
          senderIgsid: String(event.sender.id),
          recipientId: String(event.recipient.id),
          text: String(event.message.text || '[Attachment / non-text message]').slice(0, 3500),
          direction: isEcho ? 'outbound' : 'inbound',
          status: isEcho ? 'delivered' : 'received',
          sentOrReceivedAt,
          windowExpiresAt,
        };
        pushBufferedInstagramMessage(buffered);
        accepted += 1;
      }
    }
  }

  return { accepted, duplicatesSkipped, statusUpdates };
}

/**
 * Dispatches a CEO-approved Instagram reply strictly via Meta's official Graph API,
 * enforcing: valid IGSID, suppression check, duplicate-send prevention, and 24-hour window check.
 */
export async function sendApprovedInstagramMessage(params: {
  recipientIgScopedId: string;
  messageText: string;
  windowExpiresAt?: string;
  idempotencyKey?: string;
  suppressed?: boolean;
}): Promise<{
  dispatched: boolean;
  duplicateBlocked?: boolean;
  providerMessageId?: string;
  sentAt?: string;
  message: string;
}> {
  if (params.suppressed) {
    return {
      dispatched: false,
      message: 'Blocked: Recipient is on the suppression list. No Instagram message was sent.',
    };
  }

  const igsid = params.recipientIgScopedId.trim();
  if (!/^[0-9]{5,40}$/.test(igsid)) {
    return {
      dispatched: false,
      message:
        'Blocked: Meta Messaging API requires a valid numeric Instagram-scoped recipient ID (IGSID) from a real inbound conversation. Unsolicited cold DMs via scraping/bots are prohibited.',
    };
  }

  const text = params.messageText.trim();
  if (!text) {
    return { dispatched: false, message: 'Blocked: Instagram reply message cannot be empty.' };
  }

  // Enforce Meta's 24-hour customer messaging window when known
  if (params.windowExpiresAt && params.windowExpiresAt.trim()) {
    const expMs = Date.parse(params.windowExpiresAt);
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      return {
        dispatched: false,
        message:
          'Blocked by Meta Policy: The 24-hour standard customer reply window for this conversation has expired. Wait for the user to message again before replying.',
      };
    }
  }

  const dedupeKey =
    params.idempotencyKey?.trim() ||
    `ig:${igsid}:${crypto.createHash('sha256').update(text).digest('hex').slice(0, 16)}`;
  const dup = checkDuplicateSend(dedupeKey);
  if (dup.isDuplicate) {
    return {
      dispatched: false,
      duplicateBlocked: true,
      providerMessageId: dup.providerMessageId,
      message: `Duplicate send prevented: this Instagram reply was already sent (Message ID: ${dup.providerMessageId}).`,
    };
  }

  const creds = getEffectiveInstagramCredentials();
  const vault = getInstagramVault();
  if (!creds.accessToken || !creds.igBusinessId || vault.status !== 'CONNECTED') {
    return {
      dispatched: false,
      message:
        'Official Meta Instagram Messaging API is not verified/connected yet. Connect & run a live test in Settings → External Service Connections before sending.',
    };
  }

  const res = await fetch(
    `${META_GRAPH_BASE}/${encodeURIComponent(creds.igBusinessId)}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { id: igsid },
        message: { text: text.slice(0, 1000) },
      }),
    }
  );

  const json = (await res.json().catch(() => ({}))) as {
    message_id?: string;
    error?: { message?: string; code?: number };
  };

  if (!res.ok || !json.message_id) {
    const errMsg = json.error?.message || `Meta Graph API returned HTTP ${res.status}.`;
    if (res.status === 401 || json.error?.code === 190) {
      vault.status = 'AUTHORIZATION_REQUIRED';
      vault.lastError = errMsg;
    }
    throw new Error(`Meta Graph API rejected Instagram reply: ${errMsg}`);
  }

  recordDispatchedSend(dedupeKey, json.message_id);
  const sentAt = new Date().toISOString();

  return {
    dispatched: true,
    providerMessageId: json.message_id,
    sentAt,
    message: `Official Meta Instagram reply sent (Message ID: ${json.message_id}).`,
  };
}

/**
 * Syncs verified webhook messages + live Meta Graph API Instagram conversations (when connected).
 */
export async function syncInstagramConversations(): Promise<{
  ok: boolean;
  messages: SyncedInstagramMessage[];
  summary: InstagramStatusSummary;
  warning?: string;
}> {
  const vault = getInstagramVault();
  const creds = getEffectiveInstagramCredentials();

  // Always include real-time verified webhook messages received by this server
  const byProviderId = new Map<string, SyncedInstagramMessage>();
  for (const w of listBufferedInstagramMessages()) {
    byProviderId.set(w.providerMessageId, {
      providerMessageId: w.providerMessageId,
      threadId: w.threadId,
      direction: w.direction,
      fromAddress: w.direction === 'inbound' ? w.senderIgsid : `@${vault.username || creds.igBusinessId || 'motionexa'}`,
      recipientName: w.direction === 'inbound' ? `IG User ${w.senderIgsid.slice(-6)}` : `IG User ${w.recipientId.slice(-6)}`,
      toAddress: w.direction === 'inbound' ? `@${vault.username || creds.igBusinessId || 'motionexa'}` : w.recipientId,
      body: w.text,
      status: w.direction === 'inbound' ? 'received' : 'delivered',
      sentOrReceivedAt: w.sentOrReceivedAt,
      windowExpiresAt: w.windowExpiresAt,
    });
  }

  let warning: string | undefined;
  if (creds.accessToken && (creds.pageId || creds.igBusinessId) && vault.status === 'CONNECTED') {
    const targetNode = creds.pageId || creds.igBusinessId!;
    try {
      const convUrl = `${META_GRAPH_BASE}/${encodeURIComponent(
        targetNode
      )}/conversations?platform=instagram&fields=${encodeURIComponent(
        'id,updated_time,participants,messages.limit(10){id,message,from,to,created_time}'
      )}&limit=15`;
      const res = await fetch(convUrl, {
        headers: { Authorization: `Bearer ${creds.accessToken}`, Accept: 'application/json' },
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: Array<{
          id: string;
          participants?: { data?: Array<{ id: string; username?: string; name?: string }> };
          messages?: {
            data?: Array<{
              id: string;
              message?: string;
              from?: { id?: string; username?: string; name?: string };
              to?: { data?: Array<{ id?: string; username?: string; name?: string }> };
              created_time?: string;
            }>;
          };
        }>;
        error?: { message?: string };
      };

      if (!res.ok) {
        warning = json.error?.message || `Graph API conversations sync returned HTTP ${res.status}.`;
      } else {
        for (const conv of json.data || []) {
          for (const m of conv.messages?.data || []) {
            if (!m.id) continue;
            const fromId = String(m.from?.id || '');
            const isOutbound =
              fromId === creds.igBusinessId || fromId === creds.pageId;
            const other = conv.participants?.data?.find(
              (p) => p.id !== creds.igBusinessId && p.id !== creds.pageId
            );
            const createdIso = m.created_time
              ? new Date(m.created_time).toISOString()
              : new Date().toISOString();
            const windowExpiresAt = isOutbound
              ? ''
              : new Date(Date.parse(createdIso) + 24 * 60 * 60 * 1000).toISOString();

            byProviderId.set(m.id, {
              providerMessageId: m.id,
              threadId: other?.id || conv.id,
              direction: isOutbound ? 'outbound' : 'inbound',
              fromAddress: isOutbound
                ? `@${vault.username || 'motionexa'}`
                : other?.id || fromId,
              recipientName: other?.username
                ? `@${other.username}`
                : other?.name || m.from?.name || `IG User ${(other?.id || fromId).slice(-6)}`,
              toAddress: isOutbound
                ? other?.id || String(m.to?.data?.[0]?.id || '')
                : `@${vault.username || 'motionexa'}`,
              body: String(m.message || '[Attachment]').slice(0, 3500),
              status: isOutbound ? 'delivered' : 'received',
              sentOrReceivedAt: createdIso,
              windowExpiresAt,
            });
          }
        }
      }
    } catch (err) {
      warning = err instanceof Error ? err.message : 'Unable to reach Meta Graph API conversations endpoint.';
    }
  }

  const messages = Array.from(byProviderId.values()).sort(
    (a, b) => Date.parse(b.sentOrReceivedAt) - Date.parse(a.sentOrReceivedAt)
  );

  return {
    ok: true,
    messages,
    summary: getInstagramStatusSummary(),
    warning,
  };
}
