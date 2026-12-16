import { getBearerHeaders, getReplayProtectedHeaders } from './agentApi';
import type {
  ExternalIntegrationStatusItem,
  GmailConnectionSummary,
  InstagramConnectionSummary,
  OutreachMessageChannel,
} from '../types/os';

export interface FullIntegrationsStatusPayload {
  integrations: ExternalIntegrationStatusItem[];
  gmail?: GmailConnectionSummary;
  instagram?: InstagramConnectionSummary;
}

export interface SyncedGmailItem {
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

export interface SyncedInstagramItem {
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

export async function fetchFullIntegrationsStatus(): Promise<FullIntegrationsStatusPayload> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/status', {
    headers,
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as FullIntegrationsStatusPayload & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Unable to load integrations status (HTTP ${res.status}).`);
  }
  return {
    integrations: data.integrations || [],
    gmail: data.gmail,
    instagram: data.instagram,
  };
}

export async function connectGmailAccountApi(accessToken: string): Promise<{
  ok: boolean;
  gmail?: GmailConnectionSummary;
  message: string;
}> {
  const headers = await getReplayProtectedHeaders();
  const res = await fetch('/api/integrations/gmail/connect', {
    method: 'POST',
    headers,
    body: JSON.stringify({ accessToken }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    gmail?: GmailConnectionSummary;
    message?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    gmail: data.gmail,
    message: data.message || data.error || 'Gmail connection check finished.',
  };
}

export async function testGmailConnectionApi(): Promise<{
  ok: boolean;
  status: string;
  gmail?: GmailConnectionSummary;
  message: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/gmail/test', {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    status?: string;
    gmail?: GmailConnectionSummary;
    message?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    status: data.status || data.gmail?.status || 'ERROR',
    gmail: data.gmail,
    message: data.message || data.error || 'Gmail connection test completed.',
  };
}

export async function disconnectGmailApi(): Promise<{
  ok: boolean;
  gmail?: GmailConnectionSummary;
  message: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/gmail/disconnect', {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    gmail?: GmailConnectionSummary;
    message?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    gmail: data.gmail,
    message: data.message || data.error || 'Gmail disconnected.',
  };
}

export async function syncGmailInboxApi(maxResults = 20): Promise<{
  ok: boolean;
  messages: SyncedGmailItem[];
  gmail?: GmailConnectionSummary;
  error?: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/gmail/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({ maxResults }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    messages?: SyncedGmailItem[];
    summary?: GmailConnectionSummary;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    messages: data.messages || [],
    gmail: data.summary,
    error: data.error,
  };
}

export async function testInstagramConnectionApi(): Promise<{
  ok: boolean;
  status: string;
  instagram?: InstagramConnectionSummary;
  message: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/instagram/test', {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    status?: string;
    instagram?: InstagramConnectionSummary;
    message?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    status: data.status || data.instagram?.status || 'ERROR',
    instagram: data.instagram,
    message: data.message || data.error || 'Instagram connection test completed.',
  };
}

export async function disconnectInstagramApi(): Promise<{
  ok: boolean;
  instagram?: InstagramConnectionSummary;
  message: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/instagram/disconnect', {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    instagram?: InstagramConnectionSummary;
    message?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    instagram: data.instagram,
    message: data.message || data.error || 'Instagram disconnected.',
  };
}

export async function syncInstagramInboxApi(): Promise<{
  ok: boolean;
  messages: SyncedInstagramItem[];
  instagram?: InstagramConnectionSummary;
  warning?: string;
  error?: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/instagram/sync', {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    messages?: SyncedInstagramItem[];
    summary?: InstagramConnectionSummary;
    warning?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    messages: data.messages || [],
    instagram: data.summary,
    warning: data.warning,
    error: data.error,
  };
}

export async function sendApprovedOutreachApi(params: {
  channel: OutreachMessageChannel;
  to: string;
  subject?: string;
  body: string;
  threadId?: string;
  inReplyToMessageId?: string;
  windowExpiresAt?: string;
  idempotencyKey: string;
  suppressed: boolean;
  ceoApproved: true;
}): Promise<{
  dispatched: boolean;
  duplicateBlocked?: boolean;
  providerMessageId?: string;
  threadId?: string;
  fromAddress?: string;
  sentAt?: string;
  message: string;
}> {
  const headers = await getReplayProtectedHeaders();
  const res = await fetch('/api/outreach/send', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    dispatched?: boolean;
    duplicateBlocked?: boolean;
    providerMessageId?: string;
    threadId?: string;
    fromAddress?: string;
    sentAt?: string;
    message?: string;
    error?: string;
  };
  return {
    dispatched: Boolean(res.ok && data.dispatched),
    duplicateBlocked: Boolean(data.duplicateBlocked),
    providerMessageId: data.providerMessageId,
    threadId: data.threadId,
    fromAddress: data.fromAddress,
    sentAt: data.sentAt,
    message: data.message || data.error || `Send failed (HTTP ${res.status}).`,
  };
}

export async function generateAiOutreachDraftApi(params: {
  channel: OutreachMessageChannel;
  purpose: 'client_acquisition' | 'client_update' | 'editor_recruitment' | 'follow_up' | 'contextual_reply';
  recipientName: string;
  recipientAddress: string;
  entitySummary: string;
  conversationContext?: string;
  customInstructions?: string;
}): Promise<{
  subject: string;
  body: string;
  suggestedFollowUpDays: number;
  rationale: string;
  modelUsed: string;
  totalTokens: number;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/outreach/draft-ai', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    draft?: {
      subject: string;
      body: string;
      suggestedFollowUpDays: number;
      rationale: string;
      modelUsed: string;
      totalTokens: number;
    };
    error?: string;
  };
  if (!res.ok || !data.draft) {
    throw new Error(data.error || `AI draft generation failed (HTTP ${res.status}).`);
  }
  return data.draft;
}
