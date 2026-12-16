import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { getEnvStatus } from './config.ts';
import { getGmailStatusSummary, sendApprovedGmailEmail } from './gmailService.ts';
import {
  getInstagramStatusSummary,
  sendApprovedInstagramMessage,
} from './instagramService.ts';
import type { DetailedConnectionStatus } from './tokenVault.ts';

const execFileAsync = promisify(execFile);

export type IntegrationConnectionStatus =
  | DetailedConnectionStatus
  | 'BINARY_ONLY_UNCONFIGURED';

export interface ExternalIntegrationItem {
  id: 'gemini' | 'tavily_free' | 'firecrawl_keyless' | 'email' | 'instagram' | 'ffmpeg' | 'razorpay';
  name: string;
  status: IntegrationConnectionStatus;
  provider: string;
  details: string;
  requiredEnvVars: string[];
  accountLabel?: string | null;
  verifiedAt?: string | null;
  lastError?: string | null;
}

export async function checkFfmpegBinary(): Promise<{ available: boolean; version: string }> {
  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-version'], {
      shell: false,
      timeout: 3000,
    });
    const firstLine = (stdout || '').split('\n')[0]?.trim() || 'ffmpeg detected';
    return { available: true, version: firstLine };
  } catch {
    return { available: false, version: 'FFmpeg binary not installed on server' };
  }
}

export async function getAllIntegrationsStatus(): Promise<ExternalIntegrationItem[]> {
  const env = getEnvStatus();
  const ffmpeg = await checkFfmpegBinary();
  const gmail = getGmailStatusSummary();
  const ig = getInstagramStatusSummary();

  const tavilyStatus: IntegrationConnectionStatus = env.tavilyConfigured ? 'CONNECTED' : 'NOT_CONNECTED';
  const tavilyDetails = env.tavilyConfigured
    ? 'Tavily Free Researcher Plan connected server-side (1,000 free credits/mo, no credit card, pauses at limit without billing).'
    : 'Not Connected — Recommended ₹0 search API (1,000 free credits/mo, no credit card). Add TAVILY_API_KEY in Settings > Secrets.';

  const firecrawlStatus: IntegrationConnectionStatus = env.firecrawlKeylessEnabled
    ? 'CONNECTED'
    : 'DISCONNECTED';
  const firecrawlDetails = env.firecrawlKeylessEnabled
    ? 'Optional ₹0 keyless fallback enabled (no API key or card required; capped per IP daily; prototyping & lightweight commercial terms apply).'
    : 'Disconnected — Disabled via DISABLE_FIRECRAWL_KEYLESS=true.';

  const emailDetails =
    gmail.status === 'CONNECTED'
      ? `Verified live via Google Gmail API as ${gmail.connectedEmail} (${gmail.messagesTotal ?? 0} messages, ${gmail.threadsTotal ?? 0} threads). ₹0 free tier; CEO approval required before sending.`
      : gmail.lastError
      ? gmail.lastError
      : `Sign in with ${gmail.expectedEmail} via Google OAuth below to connect the official Gmail API (₹0 free, no paid email service required).`;

  const igDetails =
    ig.status === 'CONNECTED'
      ? `Verified live via Meta Graph API as @${ig.username || ig.igBusinessId} (IG Business ID: ${ig.igBusinessId}). Official webhooks & 24h reply window enforced.`
      : ig.lastError
      ? ig.lastError
      : ig.oauthConfigured
      ? 'Meta App credentials configured on server. Click Connect Instagram Professional Account to complete OAuth authorization and run a live Graph API test.'
      : 'Add META_APP_ID, META_APP_SECRET, and META_WEBHOOK_VERIFY_TOKEN (or META_ACCESS_TOKEN + META_IG_BUSINESS_ID) in Settings → Secrets (₹0 Meta Developer App).';

  const ffmpegStatus: IntegrationConnectionStatus =
    ffmpeg.available && env.videoStorageConfigured
      ? 'CONNECTED'
      : ffmpeg.available
      ? 'BINARY_ONLY_UNCONFIGURED'
      : 'NOT_CONNECTED';
  const ffmpegDetails =
    ffmpeg.available && env.videoStorageConfigured
      ? `${ffmpeg.version} · Video storage bucket configured.`
      : ffmpeg.available
      ? `Local FFmpeg binary ready (${ffmpeg.version.slice(0, 48)}), but VIDEO_STORAGE_BUCKET is not configured yet.`
      : 'Not Connected — FFmpeg binary and VIDEO_STORAGE_BUCKET not configured.';

  const razorpayStatus: IntegrationConnectionStatus = env.razorpayConfigured ? 'CONNECTED' : 'NOT_CONNECTED';
  const razorpayDetails = env.razorpayConfigured
    ? 'Razorpay API keys and webhook secret configured on server.'
    : 'Not Connected — Add RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET in Settings > Secrets.';

  return [
    {
      id: 'email',
      name: `Official Gmail API (${gmail.expectedEmail})`,
      status: gmail.status,
      provider: 'Google Gmail API · OAuth 2.0 (₹0 Free)',
      details: emailDetails,
      requiredEnvVars: [],
      accountLabel: gmail.connectedEmail,
      verifiedAt: gmail.verifiedAt,
      lastError: gmail.lastError,
    },
    {
      id: 'instagram',
      name: 'Official Meta Instagram Messaging API',
      status: ig.status,
      provider: 'Meta Graph API v21.0 + Signed Webhooks (₹0 Free)',
      details: igDetails,
      requiredEnvVars: ['META_APP_ID', 'META_APP_SECRET', 'META_WEBHOOK_VERIFY_TOKEN'],
      accountLabel: ig.username ? `@${ig.username}` : ig.igBusinessId,
      verifiedAt: ig.verifiedAt,
      lastError: ig.lastError,
    },
    {
      id: 'gemini',
      name: 'Gemini AI (Free Tier)',
      status: env.geminiConfigured ? 'CONNECTED' : 'NOT_CONNECTED',
      provider: '@google/genai (Free Tier — ₹0 target spend)',
      details: env.geminiConfigured
        ? 'Connected server-side on existing free tier for structured analysis, outreach drafting & optional Google Search grounding. Automatically pauses on 429 without paid upgrades.'
        : 'Not Connected — GEMINI_API_KEY is missing in server environment.',
      requiredEnvVars: ['GEMINI_API_KEY'],
    },
    {
      id: 'tavily_free',
      name: 'Tavily Search API (Free Tier)',
      status: tavilyStatus,
      provider: 'Tavily Researcher Plan (1,000 credits/mo · No Card)',
      details: tavilyDetails,
      requiredEnvVars: ['TAVILY_API_KEY'],
    },
    {
      id: 'firecrawl_keyless',
      name: 'Firecrawl Keyless Search (Fallback)',
      status: firecrawlStatus,
      provider: 'Firecrawl v2 Keyless Endpoint (₹0 · IP-Capped)',
      details: firecrawlDetails,
      requiredEnvVars: [],
    },
    {
      id: 'ffmpeg',
      name: 'FFmpeg Video QC & Watermark Worker',
      status: ffmpegStatus,
      provider: 'FFmpeg CLI + Video Storage',
      details: ffmpegDetails,
      requiredEnvVars: ['VIDEO_STORAGE_BUCKET'],
    },
    {
      id: 'razorpay',
      name: 'Razorpay Payment Gateway & Webhooks',
      status: razorpayStatus,
      provider: 'Razorpay REST + HMAC-SHA256 Webhook',
      details: razorpayDetails,
      requiredEnvVars: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'],
    },
  ];
}

/**
 * Gmail-first approved email dispatch (₹0 official Gmail API for contact.motionexa@gmail.com).
 * Never requires paid email services.
 */
export async function dispatchApprovedEmail(params: {
  to: string;
  subject: string;
  textBody: string;
  unsubscribed: boolean;
  threadId?: string;
  idempotencyKey?: string;
}): Promise<{ dispatched: boolean; providerId?: string; threadId?: string; message: string }> {
  const res = await sendApprovedGmailEmail({
    to: params.to,
    subject: params.subject,
    textBody: params.textBody,
    suppressed: params.unsubscribed,
    threadId: params.threadId,
    idempotencyKey: params.idempotencyKey,
  });

  return {
    dispatched: res.dispatched,
    providerId: res.providerMessageId,
    threadId: res.threadId,
    message: res.message,
  };
}

/**
 * Official Meta Graph API Instagram reply dispatch (enforces valid IGSID, 24h window, and CEO approval).
 */
export async function dispatchApprovedInstagramDm(params: {
  recipientIgScopedId: string;
  messageText: string;
  windowExpiresAt?: string;
  idempotencyKey?: string;
  suppressed?: boolean;
}): Promise<{ dispatched: boolean; providerId?: string; message: string }> {
  const res = await sendApprovedInstagramMessage({
    recipientIgScopedId: params.recipientIgScopedId,
    messageText: params.messageText,
    windowExpiresAt: params.windowExpiresAt,
    idempotencyKey: params.idempotencyKey,
    suppressed: params.suppressed,
  });
  return {
    dispatched: res.dispatched,
    providerId: res.providerMessageId,
    message: res.message,
  };
}

export function verifyRazorpayWebhookSignature(
  rawBody: Buffer,
  receivedSignature: string | undefined
): { configured: boolean; valid: boolean; reason: string } {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    return {
      configured: false,
      valid: false,
      reason: 'RAZORPAY_WEBHOOK_SECRET is not configured on the server.',
    };
  }
  if (!receivedSignature || !/^[a-f0-9]{64}$/i.test(receivedSignature.trim())) {
    return {
      configured: true,
      valid: false,
      reason: 'Missing or malformed x-razorpay-signature header.',
    };
  }

  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  const receivedBuf = Buffer.from(receivedSignature.trim(), 'hex');

  if (expectedBuf.length !== receivedBuf.length) {
    return { configured: true, valid: false, reason: 'Webhook signature length mismatch.' };
  }

  const matches = crypto.timingSafeEqual(expectedBuf, receivedBuf);
  return {
    configured: true,
    valid: matches,
    reason: matches ? 'Verified HMAC-SHA256 Razorpay signature.' : 'Invalid Razorpay webhook signature.',
  };
}

export function checkFinalFileReleaseEligibility(project: {
  paymentStatus?: string;
  status?: string;
}): { allowed: boolean; reason: string } {
  if (project.paymentStatus !== 'paid') {
    return {
      allowed: false,
      reason:
        'Blocked by Motionexa Payment Gate: Final unwatermarked files cannot be released until paymentStatus is verified as "paid".',
    };
  }
  if (project.status !== 'CLIENT APPROVAL' && project.status !== 'COMPLETED') {
    return {
      allowed: false,
      reason:
        'Blocked by Motionexa Approval Gate: Client must approve the watermarked preview (status = CLIENT APPROVAL) before final unwatermarked release.',
    };
  }
  return {
    allowed: true,
    reason: 'Verified paid and client-approved for unwatermarked final master release.',
  };
}
