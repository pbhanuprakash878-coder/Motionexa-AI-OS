import 'dotenv/config';
import cookieParser from 'cookie-parser';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { WorkspaceContextSnapshot } from './server/agents/definitions.ts';
import {
  AGENT_REGISTRY,
  decideAgentApproval,
  isAgentSlug,
  resolveVerifiedUserRole,
  runAgentExecution,
  syncAgentControlCache,
} from './server/agents/orchestrator.ts';
import {
  generateCreativeBrief,
  runMotionexaAssistantChat,
  type AssistantChatMessage,
} from './server/assistantService.ts';
import {
  getAutomationDashboardStatus,
  hydrateAutomationControlsFromFirestore,
  initAutomationWorkerOnBoot,
  isValidAutomationModule,
  recordGmailTestEmailResult,
  refreshCeoRuntimeSession,
  runExternalCronTick,
  setEmailOutreachPaused,
  startAutomationModule,
  startBothAutomations,
  stopAllAutomations,
  stopAutomationModule,
  toggleStrategyEnabled,
  updateAutomationModuleConfig,
  type AutomationWorkspaceSnapshot,
} from './server/automationEngine.ts';
import { SERVER_PORT } from './server/config.ts';
import { requireFirebaseAuth, type AuthenticatedRequest } from './server/firebaseAuth.ts';
import { FirestoreRestError } from './server/firestoreRest.ts';
import {
  connectAndVerifyGmailAccount,
  disconnectGmailAccount,
  getGmailStatusSummary,
  sendApprovedGmailEmail,
  sendGmailTestEmail,
  syncRecentGmailMessages,
  testLiveGmailConnection,
} from './server/gmailService.ts';
import {
  buildMetaOAuthAuthorizationUrl,
  completeMetaOAuthCallback,
  disconnectInstagramAccount,
  getInstagramStatusSummary,
  processInstagramWebhookPayload,
  sendApprovedInstagramMessage,
  syncInstagramConversations,
  testLiveInstagramConnection,
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
} from './server/instagramService.ts';
import {
  getAllIntegrationsStatus,
  verifyRazorpayWebhookSignature,
} from './server/integrations.ts';
import { buildSafeDiagnostic, logAgentError, logAgentEvent, makeRequestId } from './server/logger.ts';
import { generateOutreachDraft } from './server/outreachAiService.ts';
import { requireReplayProtection } from './server/replayGuard.ts';
import { runClientAcquisitionResearch } from './server/research/clientAcquisitionAgent.ts';
import { runEditorRecruitmentResearch } from './server/research/editorRecruitmentAgent.ts';
import { clearSearchCache, setManualResearchPause } from './server/research/quotaAndCache.ts';
import { getDueScheduledJobs, syncScheduledJobsRegistry, type ScheduledJobSnapshot } from './server/research/scheduler.ts';
import { getResearchQuotaStatusPayload, type SearchProviderId } from './server/research/searchProviders.ts';
import { META_STATE_COOKIE_NAME, renderOAuthCallbackHtml } from './server/tokenVault.ts';

function parseWorkspaceContext(raw: unknown): WorkspaceContextSnapshot | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  return raw as WorkspaceContextSnapshot;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  // CRITICAL: Nginx terminates TLS upstream; trust proxy is required for Secure SameSite=None OAuth cookies
  app.set('trust proxy', 1);
  app.use(cookieParser());

  const META_STATE_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/auth/meta/callback',
  };

  // 1a. Raw-body Razorpay Webhook (MUST come before express.json() so HMAC verifies raw bytes)
  app.post(
    '/api/integrations/razorpay/webhook',
    express.raw({ type: 'application/json', limit: '512kb' }),
    (req: Request, res: Response) => {
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('', 'utf8');
      const signature = req.header('x-razorpay-signature');
      const verification = verifyRazorpayWebhookSignature(rawBody, signature);

      if (!verification.configured) {
        res.status(503).json({
          status: 'NOT_CONNECTED',
          verified: false,
          error: verification.reason,
        });
        return;
      }

      if (!verification.valid) {
        res.status(401).json({
          verified: false,
          error: verification.reason,
        });
        return;
      }

      let eventName = 'unknown';
      try {
        const parsed = JSON.parse(rawBody.toString('utf8')) as { event?: string };
        eventName = String(parsed.event || 'unknown');
      } catch {
        res.status(400).json({ verified: false, error: 'Malformed webhook JSON payload.' });
        return;
      }

      res.status(200).json({
        verified: true,
        event: eventName,
        message: 'Razorpay HMAC-SHA256 webhook verified.',
      });
    }
  );

  // 1b. Official Meta Instagram Webhook Verification Challenge (GET)
  app.get('/api/webhooks/instagram', (req: Request, res: Response) => {
    const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : undefined;
    const verifyToken =
      typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : undefined;
    const challenge =
      typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : undefined;

    const result = verifyMetaWebhookChallenge({ mode, verifyToken, challenge });
    res.status(result.status).type('text/plain').send(result.body);
  });

  // 1c. Official Meta Instagram Webhook Event Receiver (POST with raw-body HMAC-SHA256 signature verification)
  app.post(
    '/api/webhooks/instagram',
    express.raw({ type: 'application/json', limit: '512kb' }),
    (req: Request, res: Response) => {
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('', 'utf8');
      const signature = req.header('x-hub-signature-256');
      const verification = verifyMetaWebhookSignature(rawBody, signature);

      if (!verification.configured) {
        res.status(503).json({ verified: false, error: verification.reason });
        return;
      }
      if (!verification.valid) {
        res.status(401).json({ verified: false, error: verification.reason });
        return;
      }

      try {
        const payload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
        const summary = processInstagramWebhookPayload(payload);
        res.status(200).json({ verified: true, ...summary });
      } catch {
        res.status(400).json({ verified: false, error: 'Malformed Instagram webhook JSON payload.' });
      }
    }
  );

  // 1d. Official Meta OAuth 2.0 Callback Handler (register BOTH with and without trailing slash)
  app.get(['/auth/meta/callback', '/auth/meta/callback/'], async (req: Request, res: Response) => {
    const error = typeof req.query['error_description'] === 'string'
      ? req.query['error_description']
      : typeof req.query['error'] === 'string'
      ? req.query['error']
      : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[META_STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(META_STATE_COOKIE_NAME, META_STATE_COOKIE_OPTIONS);

    const outcome = await completeMetaOAuthCallback({ code, state, stateNonce, error });
    if (!outcome.ok) {
      // Never return 502/503/504 from callback (AI Studio Nginx proxy intercepts them)
      const safeStatus = outcome.httpStatus === 400 ? 400 : 500;
      res
        .status(safeStatus)
        .type('html')
        .send(
          renderOAuthCallbackHtml(false, {
            messageType: 'META_OAUTH_ERROR',
            error: outcome.error || 'Meta authorization failed.',
          })
        );
      return;
    }

    res
      .status(200)
      .type('html')
      .send(
        renderOAuthCallbackHtml(true, {
          messageType: 'META_OAUTH_SUCCESS',
          username: outcome.username || '',
        })
      );
  });

  // 2. Standard JSON middleware for all other API routes
  app.use('/api', express.json({ limit: '2mb' }));

  // 3. Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'motionexa-os-backend' });
  });

  // 4. Live External Integrations Status (CEO gets full Gmail + Meta details; non-CEO gets non-sensitive status only)
  app.get('/api/integrations/status', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      const integrations = await getAllIntegrationsStatus();
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.json({
          integrations: integrations.map((i) => ({
            id: i.id,
            name: i.name,
            status: i.status,
            provider: i.provider,
            details: 'Managed by CEO in System Settings.',
            requiredEnvVars: [],
          })),
        });
        return;
      }
      res.json({
        integrations,
        gmail: getGmailStatusSummary(),
        instagram: getInstagramStatusSummary(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to check integrations status.',
      });
    }
  });

  // 5a. Gmail Connect & Live Verify (CEO only — strictly enforces contact.motionexa@gmail.com)
  app.post(
    '/api/integrations/gmail/connect',
    requireFirebaseAuth,
    requireReplayProtection,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      try {
        const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
        if (actor.role !== 'ceo' || actor.status !== 'active') {
          res.status(403).json({ error: 'Only an active CEO can authorize Gmail integration.', requestId });
          return;
        }
        const accessToken = typeof req.body?.accessToken === 'string' ? req.body.accessToken : '';
        const result = await connectAndVerifyGmailAccount({
          accessToken,
          actorUid: req.authUser!.uid,
        });
        logAgentEvent({
          requestId,
          uid: req.authUser!.uid,
          detectedRole: actor.role,
          operation: 'GMAIL_CONNECT',
          httpStatus: result.httpStatus,
          message: result.message,
        });
        res.status(result.httpStatus).json({
          requestId,
          ok: result.ok,
          gmail: result.summary,
          message: result.message,
        });
      } catch (err) {
        res.status(500).json({
          requestId,
          ok: false,
          error: err instanceof Error ? err.message : 'Gmail connection verification failed.',
        });
      }
    }
  );

  // 5b. Gmail Live API Test (CEO only; also supports legacy /api/integrations/email/test path)
  const handleGmailTest = async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can test the Gmail connection.', requestId });
        return;
      }
      const result = await testLiveGmailConnection();
      res.status(result.httpStatus).json({
        requestId,
        ok: result.ok,
        status: result.summary.status,
        dispatched: false,
        gmail: result.summary,
        message: result.message,
      });
    } catch (err) {
      res.status(500).json({
        requestId,
        ok: false,
        status: 'ERROR',
        error: err instanceof Error ? err.message : 'Gmail API test failed.',
      });
    }
  };
  app.post('/api/integrations/gmail/test', requireFirebaseAuth, handleGmailTest);
  app.post('/api/integrations/email/test', requireFirebaseAuth, handleGmailTest);

  // 5c. Gmail Disconnect (CEO only)
  app.post('/api/integrations/gmail/disconnect', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
    if (actor.role !== 'ceo' || actor.status !== 'active') {
      res.status(403).json({ error: 'Only an active CEO can disconnect Gmail.', requestId });
      return;
    }
    const summary = disconnectGmailAccount();
    res.json({ requestId, ok: true, gmail: summary, message: 'Gmail disconnected and server token cleared.' });
  });

  // 5d. Gmail Live Inbox & Replies Sync (CEO only)
  app.post('/api/integrations/gmail/sync', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can sync Gmail messages.', requestId });
        return;
      }
      const maxResults = Number(req.body?.maxResults || 20);
      const result = await syncRecentGmailMessages(maxResults);
      res.status(result.httpStatus).json({ requestId, ...result });
    } catch (err) {
      res.status(500).json({
        requestId,
        ok: false,
        messages: [],
        error: err instanceof Error ? err.message : 'Gmail sync failed.',
      });
    }
  });

  // 5e. Meta Instagram OAuth URL Generator (CEO only — sets browser-bound state nonce cookie)
  app.get('/api/integrations/instagram/oauth/url', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
    if (actor.role !== 'ceo' || actor.status !== 'active') {
      res.status(403).json({ error: 'Only an active CEO can authorize Instagram integration.', requestId });
      return;
    }
    const built = buildMetaOAuthAuthorizationUrl(req.authUser!.uid);
    if (!built.ok || !built.url || !built.nonce) {
      res.status(400).json({
        requestId,
        error: built.error || 'Meta OAuth is not configured.',
        instagram: getInstagramStatusSummary(),
      });
      return;
    }
    res.cookie(META_STATE_COOKIE_NAME, built.nonce, {
      ...META_STATE_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });
    res.json({ requestId, url: built.url });
  });

  // 5f. Meta Instagram Live Graph API Test (CEO only)
  app.post('/api/integrations/instagram/test', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can test Instagram Messaging API.', requestId });
        return;
      }
      const result = await testLiveInstagramConnection();
      res.status(result.httpStatus).json({
        requestId,
        ok: result.ok,
        status: result.summary.status,
        instagram: result.summary,
        message: result.message,
      });
    } catch (err) {
      res.status(500).json({
        requestId,
        ok: false,
        status: 'ERROR',
        error: err instanceof Error ? err.message : 'Instagram API test failed.',
      });
    }
  });

  // 5g. Meta Instagram Disconnect (CEO only)
  app.post('/api/integrations/instagram/disconnect', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
    if (actor.role !== 'ceo' || actor.status !== 'active') {
      res.status(403).json({ error: 'Only an active CEO can disconnect Instagram.', requestId });
      return;
    }
    const summary = disconnectInstagramAccount();
    res.json({ requestId, ok: true, instagram: summary, message: 'Instagram Messaging disconnected and server token cleared.' });
  });

  // 5h. Meta Instagram Conversations & Webhook Inbox Sync (CEO only)
  app.post('/api/integrations/instagram/sync', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can sync Instagram conversations.', requestId });
        return;
      }
      const result = await syncInstagramConversations();
      res.status(200).json({ requestId, ...result });
    } catch (err) {
      res.status(500).json({
        requestId,
        ok: false,
        messages: [],
        error: err instanceof Error ? err.message : 'Instagram conversation sync failed.',
      });
    }
  });

  // 5i. Unified Outreach Send (CEO-only + Replay Protected + Mandatory CEO Approval + Suppression + Dedupe)
  app.post(
    '/api/outreach/send',
    requireFirebaseAuth,
    requireReplayProtection,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      try {
        const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
        if (actor.role !== 'ceo' || actor.status !== 'active') {
          res.status(403).json({ error: 'Only an active CEO can send outbound outreach messages.', requestId });
          return;
        }
        if (req.body?.ceoApproved !== true) {
          res.status(403).json({
            error: 'Blocked: Explicit CEO approval confirmation (ceoApproved=true) is required before sending.',
            requestId,
          });
          return;
        }

        const channel = req.body?.channel === 'instagram' ? 'instagram' : 'email';
        const suppressed = req.body?.suppressed === true;
        const idempotencyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '';

        if (channel === 'email') {
          const dispatch = await sendApprovedGmailEmail({
            to: String(req.body?.to || ''),
            subject: String(req.body?.subject || ''),
            textBody: String(req.body?.body || ''),
            threadId: typeof req.body?.threadId === 'string' ? req.body.threadId : undefined,
            inReplyToMessageId:
              typeof req.body?.inReplyToMessageId === 'string' ? req.body.inReplyToMessageId : undefined,
            idempotencyKey,
            suppressed,
          });
          logAgentEvent({
            requestId,
            uid: req.authUser!.uid,
            detectedRole: actor.role,
            operation: 'OUTREACH_SEND_GMAIL',
            httpStatus: dispatch.dispatched ? 200 : 400,
            message: dispatch.message,
          });
          res.status(dispatch.dispatched ? 200 : 400).json({
            requestId,
            channel: 'email',
            ...dispatch,
          });
          return;
        }

        const dispatch = await sendApprovedInstagramMessage({
          recipientIgScopedId: String(req.body?.to || ''),
          messageText: String(req.body?.body || ''),
          windowExpiresAt:
            typeof req.body?.windowExpiresAt === 'string' ? req.body.windowExpiresAt : undefined,
          idempotencyKey,
          suppressed,
        });
        logAgentEvent({
          requestId,
          uid: req.authUser!.uid,
          detectedRole: actor.role,
          operation: 'OUTREACH_SEND_INSTAGRAM',
          httpStatus: dispatch.dispatched ? 200 : 400,
          message: dispatch.message,
        });
        res.status(dispatch.dispatched ? 200 : 400).json({
          requestId,
          channel: 'instagram',
          ...dispatch,
        });
      } catch (err) {
        res.status(500).json({
          requestId,
          dispatched: false,
          error: err instanceof Error ? err.message : 'Outbound dispatch failed.',
        });
      }
    }
  );

  // 5j. Unified Outreach AI Draft & Contextual Reply Generator (CEO-only; free-tier Gemini; stateless & never auto-sends)
  app.post(
    '/api/outreach/draft-ai',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      try {
        const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
        if (actor.role !== 'ceo' || actor.status !== 'active') {
          res.status(403).json({ error: 'Only an active CEO can generate outreach drafts.', requestId });
          return;
        }
        const channel = req.body?.channel === 'instagram' ? 'instagram' : 'email';
        const rawPurpose = String(req.body?.purpose || 'client_acquisition');
        const purpose =
          rawPurpose === 'client_update' ||
          rawPurpose === 'editor_recruitment' ||
          rawPurpose === 'follow_up' ||
          rawPurpose === 'contextual_reply'
            ? rawPurpose
            : 'client_acquisition';

        const draft = await generateOutreachDraft({
          channel,
          purpose,
          recipientName: String(req.body?.recipientName || ''),
          recipientAddress: String(req.body?.recipientAddress || ''),
          entitySummary: String(req.body?.entitySummary || ''),
          conversationContext:
            typeof req.body?.conversationContext === 'string' ? req.body.conversationContext : undefined,
          customInstructions:
            typeof req.body?.customInstructions === 'string' ? req.body.customInstructions : undefined,
        });
        res.status(200).json({ requestId, draft });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'AI draft generation failed.';
        res.status(msg.includes('429') ? 429 : 500).json({ requestId, error: msg });
      }
    }
  );

  // 5k. Global Motionexa AI Assistant Chat (Authenticated active users; role-scoped; free-tier Gemini)
  app.post(
    '/api/assistant/chat',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      try {
        const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
        if (actor.status !== 'active') {
          res.status(403).json({ error: 'Only active workspace accounts can use the AI Assistant.', requestId });
          return;
        }
        const message = String(req.body?.message || '').trim();
        if (!message) {
          res.status(400).json({ error: 'Message cannot be empty.', requestId });
          return;
        }
        const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
        const history: AssistantChatMessage[] = rawHistory
          .filter((item: unknown) => item && typeof item === 'object')
          .slice(-10)
          .map((item: { role?: unknown; content?: unknown }) => ({
            role: item.role === 'assistant' ? 'assistant' : 'user',
            content: String(item.content || '').slice(0, 1200),
          }));

        const workspaceSnapshot =
          req.body?.workspaceSnapshot &&
          typeof req.body.workspaceSnapshot === 'object' &&
          !Array.isArray(req.body.workspaceSnapshot)
            ? (req.body.workspaceSnapshot as Record<string, unknown>)
            : {};

        const result = await runMotionexaAssistantChat({
          actorName: actor.displayName || req.authUser?.email || 'User',
          actorRole: actor.role,
          activeTab: String(req.body?.activeTab || 'dashboard').slice(0, 40),
          message,
          history,
          workspaceSnapshot,
        });
        res.status(200).json({ requestId, ...result });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'AI Assistant request failed.';
        res.status(msg.includes('429') ? 429 : 500).json({ requestId, error: msg });
      }
    }
  );

  // 5l. Studio Tools — AI Creative Brief, Hook & Edit Direction Generator (CEO & Operations; free-tier Gemini)
  app.post(
    '/api/assistant/creative-brief',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      try {
        const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
        if (actor.status !== 'active' || (actor.role !== 'ceo' && actor.role !== 'operations')) {
          res.status(403).json({
            error: 'Only active CEO or Operations users can generate production creative briefs.',
            requestId,
          });
          return;
        }
        const brandOrClient = String(req.body?.brandOrClient || '').trim();
        const topic = String(req.body?.topic || '').trim();
        if (!brandOrClient || !topic) {
          res.status(400).json({ error: 'Client/Brand and Topic are required.', requestId });
          return;
        }
        const rawFormat = String(req.body?.format || 'short_form_reel');
        const format =
          rawFormat === 'youtube_long_form' ||
          rawFormat === 'podcast_repurpose' ||
          rawFormat === 'paid_ad_creative' ||
          rawFormat === 'thumbnail_concepts'
            ? rawFormat
            : 'short_form_reel';

        const brief = await generateCreativeBrief({
          brandOrClient,
          format,
          topic,
          targetAudience: String(req.body?.targetAudience || ''),
          toneAndStyle: String(req.body?.toneAndStyle || ''),
          callToAction: typeof req.body?.callToAction === 'string' ? req.body.callToAction : undefined,
        });
        res.status(200).json({ requestId, brief });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Creative brief generation failed.';
        res.status(msg.includes('429') ? 429 : 500).json({ requestId, error: msg });
      }
    }
  );

  // 6. Agent Metadata, Auth Diagnostics & Actions Catalog (Authenticated; zero tokens/secrets)
  app.get('/api/agents/catalog', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      const agents = Object.values(AGENT_REGISTRY).map((a) => ({
        slug: a.slug,
        name: a.name,
        allowedRoles: a.allowedRoles,
        permittedForCurrentUser: a.allowedRoles.includes(actor.role),
        defaultAction: a.defaultAction,
        availableActions: a.availableActions,
      }));
      res.json({
        requestId,
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        role: actor.role,
        status: actor.status,
        isBootstrappedCeo: actor.isBootstrappedCeo,
        roleSource: actor.source,
        agents,
      });
    } catch (err) {
      logAgentError({
        requestId,
        uid: req.authUser?.uid || 'unknown',
        detectedRole: 'unknown',
        operation: 'GET_AGENT_CATALOG',
        errorCode: 'CATALOG_ERROR',
        httpStatus: 500,
        message: err instanceof Error ? err.message : 'Failed to load agent catalog.',
      });
      res.status(500).json({
        requestId,
        error: err instanceof Error ? err.message : 'Failed to load agent catalog.',
      });
    }
  });

  // 6b. CEO-only Agent Pause/Active Control Cache Sync (prevents non-CEO workspaceContext pause bypass)
  app.post('/api/agents/control/sync', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can update server agent pause states.', requestId });
        return;
      }
      const states =
        req.body?.states && typeof req.body.states === 'object' && !Array.isArray(req.body.states)
          ? (req.body.states as Record<string, string>)
          : {};
      syncAgentControlCache(states);
      res.json({ ok: true, requestId });
    } catch (err) {
      res.status(500).json({
        requestId,
        error: err instanceof Error ? err.message : 'Unable to sync agent control states.',
      });
    }
  });

  // 7. Run Any of the Six AI Agents (Authenticated + Replay-Protected + Role-Checked + Live Pause/Resume Enforced)
  app.post(
    '/api/agents/:slug/run',
    requireFirebaseAuth,
    requireReplayProtection,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      const rawSlug = String(req.params.slug || '');
      if (!isAgentSlug(rawSlug)) {
        res.status(404).json({ error: `Unknown AI agent "${rawSlug}".`, requestId });
        return;
      }

      const action = typeof req.body?.action === 'string' ? req.body.action : undefined;
      const payload =
        req.body?.payload && typeof req.body.payload === 'object' && !Array.isArray(req.body.payload)
          ? (req.body.payload as Record<string, unknown>)
          : {};
      const workspaceContext = parseWorkspaceContext(req.body?.workspaceContext);

      try {
        const result = await runAgentExecution({
          requestId,
          authUser: req.authUser!,
          slug: rawSlug,
          action,
          payload,
          workspaceContext,
        });
        res.status(result.httpStatus).json(result.body);
      } catch (err) {
        const restErr = err instanceof FirestoreRestError ? err : null;
        const message = err instanceof Error ? err.message : 'Unexpected backend error while running AI agent.';
        const httpStatus = restErr?.httpStatus === 403 ? 403 : 500;
        const diagnostic = buildSafeDiagnostic({
          requestId,
          uid: req.authUser?.uid || 'unknown',
          detectedRole: 'unknown',
          agentSlug: rawSlug,
          operation: restErr?.operation || `AGENT_RUN:${action || 'default'}`,
          collection: restErr?.collection,
          docId: restErr?.docId,
          errorCode: restErr?.errorCode || 'UNHANDLED_AGENT_ERROR',
          httpStatus,
          message,
        });
        logAgentError({
          requestId,
          uid: req.authUser?.uid || 'unknown',
          detectedRole: 'unknown',
          agentSlug: rawSlug,
          operation: restErr?.operation || `AGENT_RUN:${action || 'default'}`,
          collection: restErr?.collection,
          docId: restErr?.docId,
          errorCode: restErr?.errorCode || 'UNHANDLED_AGENT_ERROR',
          httpStatus,
          message,
        });
        res.status(httpStatus).json({ error: message, requestId, diagnostic });
      }
    }
  );

  // 8. CEO Approval Decision Endpoint (Authenticated + Replay-Protected + CEO-Only + Safety Gates)
  app.post(
    '/api/agents/approvals/:approvalId/decide',
    requireFirebaseAuth,
    requireReplayProtection,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      const approvalId = String(req.params.approvalId || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(approvalId)) {
        res.status(400).json({ error: 'Invalid approvalId.', requestId });
        return;
      }

      const decision =
        req.body?.decision === 'approve'
          ? 'approve'
          : req.body?.decision === 'reject'
          ? 'reject'
          : null;
      if (!decision) {
        res.status(400).json({ error: 'Decision must be "approve" or "reject".', requestId });
        return;
      }

      const workspaceContext = parseWorkspaceContext(req.body?.workspaceContext);

      try {
        const result = await decideAgentApproval({
          requestId,
          authUser: req.authUser!,
          approvalId,
          decision,
          decisionNote: typeof req.body?.decisionNote === 'string' ? req.body.decisionNote : '',
          recipientIgScopedId:
            typeof req.body?.recipientIgScopedId === 'string' ? req.body.recipientIgScopedId : '',
          workspaceContext,
        });
        res.status(result.httpStatus).json(result.body);
      } catch (err) {
        const restErr = err instanceof FirestoreRestError ? err : null;
        const message = err instanceof Error ? err.message : 'Unexpected backend error processing approval.';
        const httpStatus = restErr?.httpStatus === 403 ? 403 : 500;
        const diagnostic = buildSafeDiagnostic({
          requestId,
          uid: req.authUser?.uid || 'unknown',
          detectedRole: 'unknown',
          operation: restErr?.operation || `APPROVAL_${decision.toUpperCase()}`,
          collection: restErr?.collection || 'agentApprovals',
          docId: restErr?.docId || approvalId,
          errorCode: restErr?.errorCode || 'UNHANDLED_APPROVAL_ERROR',
          httpStatus,
          message,
        });
        logAgentError({
          requestId,
          uid: req.authUser?.uid || 'unknown',
          detectedRole: 'unknown',
          operation: restErr?.operation || `APPROVAL_${decision.toUpperCase()}`,
          collection: restErr?.collection || 'agentApprovals',
          docId: restErr?.docId || approvalId,
          errorCode: restErr?.errorCode || 'UNHANDLED_APPROVAL_ERROR',
          httpStatus,
          message,
        });
        res.status(httpStatus).json({ error: message, requestId, diagnostic });
      }
    }
  );

  // 8b. Zero-Budget Internet Research Quota & Providers Status (CEO-only; ₹0 spend monitoring)
  app.get('/api/research/providers', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can access the Zero-Budget Research Engine.', requestId });
        return;
      }
      res.json({ requestId, ...getResearchQuotaStatusPayload() });
    } catch (err) {
      res.status(500).json({
        requestId,
        error: err instanceof Error ? err.message : 'Unable to check zero-budget search providers.',
      });
    }
  });

  // 8b-2. Zero-Budget Research Controls: Pause / Resume / Clear 24h Cache (CEO-only)
  app.post('/api/research/control', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can control Zero-Budget Research.', requestId });
        return;
      }
      const action = String(req.body?.action || '').trim();
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      if (action === 'pause') {
        setManualResearchPause(true, reason || 'Paused by CEO to conserve ₹0 free quotas.');
      } else if (action === 'resume') {
        setManualResearchPause(false);
      } else if (action === 'clear_cache') {
        clearSearchCache();
      } else {
        res.status(400).json({ error: 'Invalid action. Use "pause", "resume", or "clear_cache".', requestId });
        return;
      }
      res.json({ requestId, ...getResearchQuotaStatusPayload() });
    } catch (err) {
      res.status(500).json({
        requestId,
        error: err instanceof Error ? err.message : 'Unable to update zero-budget research control.',
      });
    }
  });

  // 8c. Scheduled Research Jobs Sync & Due Check (CEO-only)
  app.post('/api/research/jobs/sync', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can sync scheduled research jobs.', requestId });
        return;
      }
      const rawJobs = Array.isArray(req.body?.jobs) ? (req.body.jobs as ScheduledJobSnapshot[]) : [];
      syncScheduledJobsRegistry(rawJobs);
      const dueJobs = getDueScheduledJobs();
      res.json({ requestId, dueJobIds: dueJobs.map((j) => j.id), dueCount: dueJobs.length });
    } catch (err) {
      res.status(500).json({
        requestId,
        error: err instanceof Error ? err.message : 'Unable to sync scheduled research jobs.',
      });
    }
  });

  // 8d. AI Client Acquisition Agent — Live Public Internet Research (CEO-only + Replay Protected)
  app.post(
    '/api/research/client-discovery/run',
    requireFirebaseAuth,
    requireReplayProtection,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      try {
        const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
        if (actor.role !== 'ceo' || actor.status !== 'active') {
          res.status(403).json({
            error: 'Only an active CEO can execute Client Acquisition internet research.',
            requestId,
          });
          return;
        }

        const rawProvider = String(req.body?.preferredProvider || 'auto');
        const preferredProvider: SearchProviderId | 'auto' =
          rawProvider === 'tavily_free' ||
          rawProvider === 'firecrawl_keyless' ||
          rawProvider === 'public_open_index' ||
          rawProvider === 'gemini_google_search'
            ? rawProvider
            : 'auto';

        const result = await runClientAcquisitionResearch({
          actorUid: req.authUser!.uid,
          actorName: req.authUser!.name || 'CEO',
          actorRole: 'ceo',
          idToken: req.authUser!.idToken,
          input: {
            industry: String(req.body?.industry || ''),
            country: String(req.body?.country || ''),
            quantity: Number(req.body?.quantity || 6),
            nicheNotes: typeof req.body?.nicheNotes === 'string' ? req.body.nicheNotes : '',
            preferredProvider,
            allowFirecrawlKeylessFallback: req.body?.allowFirecrawlKeylessFallback !== false,
            existingJobId: typeof req.body?.existingJobId === 'string' ? req.body.existingJobId : undefined,
            jobTitle: typeof req.body?.jobTitle === 'string' ? req.body.jobTitle : undefined,
            existingDomains: Array.isArray(req.body?.existingDomains) ? req.body.existingDomains.map(String) : [],
            existingBrandNames: Array.isArray(req.body?.existingBrandNames) ? req.body.existingBrandNames.map(String) : [],
          },
        });

        res.status(200).json({ requestId, ...result });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Client discovery research failed.';
        const isQuota = message.includes('429') || message.includes('RESOURCE_EXHAUSTED') || message.includes('rate limit');
        const httpStatus = isQuota ? 429 : 400;
        const diagnostic = buildSafeDiagnostic({
          requestId,
          uid: req.authUser?.uid || 'unknown',
          detectedRole: 'ceo',
          agentSlug: 'client_acquisition',
          operation: 'CLIENT_DISCOVERY_RESEARCH',
          errorCode: isQuota ? 'QUOTA_OR_RATE_LIMIT' : 'RESEARCH_ERROR',
          httpStatus,
          message,
        });
        logAgentError({
          requestId,
          uid: req.authUser?.uid || 'unknown',
          detectedRole: 'ceo',
          agentSlug: 'client_acquisition',
          operation: 'CLIENT_DISCOVERY_RESEARCH',
          errorCode: isQuota ? 'QUOTA_OR_RATE_LIMIT' : 'RESEARCH_ERROR',
          httpStatus,
          message,
        });
        res.status(httpStatus).json({ error: message, requestId, diagnostic });
      }
    }
  );

  // 8e. AI Editor Recruitment Agent — Live Public Portfolio Research (CEO-only + Replay Protected)
  app.post(
    '/api/research/editor-recruitment/run',
    requireFirebaseAuth,
    requireReplayProtection,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      try {
        const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
        if (actor.role !== 'ceo' || actor.status !== 'active') {
          res.status(403).json({
            error: 'Only an active CEO can execute Editor Recruitment internet research.',
            requestId,
          });
          return;
        }

        const rawProvider = String(req.body?.preferredProvider || 'auto');
        const preferredProvider: SearchProviderId | 'auto' =
          rawProvider === 'tavily_free' ||
          rawProvider === 'firecrawl_keyless' ||
          rawProvider === 'gemini_google_search'
            ? rawProvider
            : 'auto';

        const result = await runEditorRecruitmentResearch({
          actorUid: req.authUser!.uid,
          actorName: req.authUser!.name || 'CEO',
          actorRole: 'ceo',
          idToken: req.authUser!.idToken,
          input: {
            requiredSkills: String(req.body?.requiredSkills || ''),
            budgetRange: String(req.body?.budgetRange || ''),
            experienceLevel: String(req.body?.experienceLevel || ''),
            availabilityRequirement: String(req.body?.availabilityRequirement || ''),
            quantity: Number(req.body?.quantity || 6),
            country: typeof req.body?.country === 'string' ? req.body.country : 'Global / Remote',
            preferredProvider,
            allowFirecrawlKeylessFallback: req.body?.allowFirecrawlKeylessFallback !== false,
            existingJobId: typeof req.body?.existingJobId === 'string' ? req.body.existingJobId : undefined,
            jobTitle: typeof req.body?.jobTitle === 'string' ? req.body.jobTitle : undefined,
            existingPortfolioKeys: Array.isArray(req.body?.existingPortfolioKeys)
              ? req.body.existingPortfolioKeys.map(String)
              : [],
            existingNames: Array.isArray(req.body?.existingNames)
              ? req.body.existingNames.map(String)
              : [],
          },
        });

        res.status(200).json({ requestId, ...result });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Editor recruitment research failed.';
        const isQuota = message.includes('429') || message.includes('RESOURCE_EXHAUSTED') || message.includes('rate limit');
        const httpStatus = isQuota ? 429 : 400;
        const diagnostic = buildSafeDiagnostic({
          requestId,
          uid: req.authUser?.uid || 'unknown',
          detectedRole: 'ceo',
          agentSlug: 'editor_recruitment',
          operation: 'EDITOR_RECRUITMENT_RESEARCH',
          errorCode: isQuota ? 'QUOTA_OR_RATE_LIMIT' : 'RESEARCH_ERROR',
          httpStatus,
          message,
        });
        logAgentError({
          requestId,
          uid: req.authUser?.uid || 'unknown',
          detectedRole: 'ceo',
          agentSlug: 'editor_recruitment',
          operation: 'EDITOR_RECRUITMENT_RESEARCH',
          errorCode: isQuota ? 'QUOTA_OR_RATE_LIMIT' : 'RESEARCH_ERROR',
          httpStatus,
          message,
        });
        res.status(httpStatus).json({ error: message, requestId, diagnostic });
      }
    }
  );

  // 8f. MANUAL AUTOMATION CONTROL SYSTEM (CEO-ONLY, PERSISTENT, REAL VERIFIED EXECUTION)
  app.get('/api/automation/status', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({
          error: 'Only an active CEO can inspect or control Motionexa automations.',
          requestId,
        });
        return;
      }
      refreshCeoRuntimeSession({
        uid: req.authUser!.uid,
        name: req.authUser!.name || 'CEO',
        idToken: req.authUser!.idToken,
      });
      await hydrateAutomationControlsFromFirestore(req.authUser!.uid, req.authUser!.idToken);
      res.json({ requestId, ...getAutomationDashboardStatus({ drainOutbox: true }) });
    } catch (err) {
      res.status(500).json({
        requestId,
        error: err instanceof Error ? err.message : 'Unable to fetch automation status.',
      });
    }
  });

  app.post('/api/automation/config', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({
          error: 'Only an active CEO can configure automation rules and limits.',
          requestId,
        });
        return;
      }
      const moduleKey = req.body?.moduleKey;
      if (!isValidAutomationModule(moduleKey)) {
        res.status(400).json({ error: 'Invalid automation moduleKey.', requestId });
        return;
      }
      refreshCeoRuntimeSession({
        uid: req.authUser!.uid,
        name: req.authUser!.name || 'CEO',
        idToken: req.authUser!.idToken,
      });
      await hydrateAutomationControlsFromFirestore(req.authUser!.uid, req.authUser!.idToken);
      const updated = await updateAutomationModuleConfig({
        moduleKey,
        actorUid: req.authUser!.uid,
        idToken: req.authUser!.idToken,
        patch: {
          autoSendGmail: typeof req.body?.autoSendGmail === 'boolean' ? req.body.autoSendGmail : undefined,
          allowInstagramReplies:
            typeof req.body?.allowInstagramReplies === 'boolean'
              ? req.body.allowInstagramReplies
              : undefined,
          dailyResearchLimit:
            req.body?.dailyResearchLimit !== undefined ? Number(req.body.dailyResearchLimit) : undefined,
          dailyOutreachLimit:
            req.body?.dailyOutreachLimit !== undefined ? Number(req.body.dailyOutreachLimit) : undefined,
          minQualifyScore:
            req.body?.minQualifyScore !== undefined ? Number(req.body.minQualifyScore) : undefined,
          intervalMinutes:
            req.body?.intervalMinutes !== undefined ? Number(req.body.intervalMinutes) : undefined,
          targetIndustry:
            typeof req.body?.targetIndustry === 'string' ? req.body.targetIndustry : undefined,
          targetCountry:
            typeof req.body?.targetCountry === 'string' ? req.body.targetCountry : undefined,
          requiredSkills:
            typeof req.body?.requiredSkills === 'string' ? req.body.requiredSkills : undefined,
        },
      });
      res.json({
        requestId,
        control: updated.control,
        clientMutations: updated.clientMutations,
        dashboard: getAutomationDashboardStatus(),
      });
    } catch (err) {
      res.status(500).json({
        requestId,
        error: err instanceof Error ? err.message : 'Unable to save automation configuration.',
      });
    }
  });

  app.post(
    '/api/automation/start',
    requireFirebaseAuth,
    requireReplayProtection,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      try {
        const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
        if (actor.role !== 'ceo' || actor.status !== 'active') {
          res.status(403).json({
            error: 'Only an active CEO can start Motionexa automations.',
            requestId,
          });
          return;
        }
        const moduleKey = req.body?.moduleKey;
        if (!isValidAutomationModule(moduleKey)) {
          res.status(400).json({ error: 'Invalid automation moduleKey.', requestId });
          return;
        }
        const workspace =
          req.body?.workspace && typeof req.body.workspace === 'object'
            ? (req.body.workspace as AutomationWorkspaceSnapshot)
            : undefined;

        const outcome = await startAutomationModule({
          moduleKey,
          actorUid: req.authUser!.uid,
          actorName: req.authUser!.name || 'CEO',
          idToken: req.authUser!.idToken,
          workspace,
        });

        res.status(outcome.httpStatus).json({
          requestId,
          ok: outcome.ok,
          message: outcome.message,
          control: outcome.control,
          run: outcome.run,
          clientMutations: outcome.clientMutations,
          dashboard: getAutomationDashboardStatus(),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to start automation.';
        res.status(500).json({
          requestId,
          ok: false,
          error: message,
          dashboard: getAutomationDashboardStatus(),
        });
      }
    }
  );

  app.post('/api/automation/stop', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({
          error: 'Only an active CEO can stop Motionexa automations.',
          requestId,
        });
        return;
      }
      const moduleKey = req.body?.moduleKey;
      if (!isValidAutomationModule(moduleKey)) {
        res.status(400).json({ error: 'Invalid automation moduleKey.', requestId });
        return;
      }
      const workspace =
        req.body?.workspace && typeof req.body.workspace === 'object'
          ? (req.body.workspace as AutomationWorkspaceSnapshot)
          : undefined;

      const outcome = await stopAutomationModule({
        moduleKey,
        actorUid: req.authUser!.uid,
        actorName: req.authUser!.name || 'CEO',
        idToken: req.authUser!.idToken,
        workspace,
      });

      res.json({
        requestId,
        ok: outcome.ok,
        message: outcome.message,
        cancelledDraftsCount: outcome.cancelledDraftsCount,
        control: outcome.control,
        clientMutations: outcome.clientMutations,
        dashboard: getAutomationDashboardStatus(),
      });
    } catch (err) {
      res.status(500).json({
        requestId,
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to stop automation.',
      });
    }
  });

  app.post('/api/automation/stop-all', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({
          error: 'Only an active CEO can trigger STOP ALL AUTOMATIONS.',
          requestId,
        });
        return;
      }
      const workspace =
        req.body?.workspace && typeof req.body.workspace === 'object'
          ? (req.body.workspace as AutomationWorkspaceSnapshot)
          : undefined;

      const outcome = await stopAllAutomations({
        actorUid: req.authUser!.uid,
        actorName: req.authUser!.name || 'CEO',
        idToken: req.authUser!.idToken,
        workspace,
      });

      res.json({
        requestId,
        ok: outcome.ok,
        message: outcome.message,
        totalCancelledDrafts: outcome.totalCancelledDrafts,
        clientMutations: outcome.clientMutations,
        dashboard: getAutomationDashboardStatus(),
      });
    } catch (err) {
      res.status(500).json({
        requestId,
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to stop all automations.',
      });
    }
  });

  // AUTOMATE BOTH: Start Leads + Hiring independently
  app.post(
    '/api/automation/start-both',
    requireFirebaseAuth,
    requireReplayProtection,
    async (req: AuthenticatedRequest, res: Response) => {
      const requestId = makeRequestId();
      try {
        const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
        if (actor.role !== 'ceo' || actor.status !== 'active') {
          res.status(403).json({ error: 'Only an active CEO can trigger AUTOMATE BOTH.', requestId });
          return;
        }
        const workspace =
          req.body?.workspace && typeof req.body.workspace === 'object'
            ? (req.body.workspace as AutomationWorkspaceSnapshot)
            : undefined;
        const outcome = await startBothAutomations({
          actorUid: req.authUser!.uid,
          actorName: req.authUser!.name || 'CEO',
          idToken: req.authUser!.idToken,
          workspace,
        });
        res.status(outcome.ok ? 200 : 400).json({
          requestId,
          ok: outcome.ok,
          message: outcome.message,
          clientMutations: outcome.clientMutations,
          dashboard: getAutomationDashboardStatus(),
        });
      } catch (err) {
        res.status(500).json({
          requestId,
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to start both automations.',
          dashboard: getAutomationDashboardStatus(),
        });
      }
    }
  );

  // Independent Pause / Resume Automatic Gmail Sending (without stopping Lead Discovery!)
  app.post('/api/automation/email-toggle', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can pause or resume instant Gmail sending.', requestId });
        return;
      }
      const paused = Boolean(req.body?.paused);
      const updated = setEmailOutreachPaused(paused);
      res.json({
        requestId,
        ok: true,
        ...updated,
        message: paused
          ? 'Instant Automatic Gmail Sending is PAUSED. Lead discovery continues and saves emails safely as drafts.'
          : 'Instant Automatic Gmail Sending is ACTIVE. Verified business emails will send automatically via contact.motionexa@gmail.com when connected.',
        dashboard: getAutomationDashboardStatus(),
      });
    } catch (err) {
      res.status(500).json({
        requestId,
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to toggle email outreach.',
      });
    }
  });

  // Enable / Disable any of the 40 Client or 30 Editor Discovery Strategies
  app.post('/api/automation/strategies/toggle', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can configure discovery strategies.', requestId });
        return;
      }
      const strategyId = String(req.body?.strategyId || '');
      const enabled = Boolean(req.body?.enabled);
      const updated = toggleStrategyEnabled(strategyId, enabled);
      res.json({
        requestId,
        ...updated,
        dashboard: getAutomationDashboardStatus(),
      });
    } catch (err) {
      res.status(400).json({
        requestId,
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to toggle strategy.',
      });
    }
  });

  // Live Gmail Test Email Verification (CEO-only)
  app.post('/api/integrations/gmail/test-send', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    const requestId = makeRequestId();
    try {
      const actor = await resolveVerifiedUserRole(req.authUser!, requestId);
      if (actor.role !== 'ceo' || actor.status !== 'active') {
        res.status(403).json({ error: 'Only an active CEO can send a live Gmail verification test email.', requestId });
        return;
      }
      const targetEmail =
        typeof req.body?.targetEmail === 'string' && req.body.targetEmail.trim()
          ? req.body.targetEmail.trim()
          : undefined;
      const result = await sendGmailTestEmail({
        targetEmail,
        actorName: req.authUser!.name || 'CEO',
      });
      recordGmailTestEmailResult({
        ok: result.ok,
        toAddress: result.toAddress,
        providerMessageId: result.providerMessageId,
        errorMessage: result.ok ? undefined : result.message,
      });
      res.status(result.httpStatus).json({
        requestId,
        ...result,
        dashboard: getAutomationDashboardStatus(),
      });
    } catch (err) {
      res.status(500).json({
        requestId,
        ok: false,
        error: err instanceof Error ? err.message : 'Gmail test email failed.',
      });
    }
  });

  // External Cron Endpoint (Cloud Scheduler / 24x7 Keep-Warm Worker Tick)
  // Protected by AUTOMATION_CRON_SECRET header (x-motionexa-cron-secret)
  app.post('/api/automation/cron-tick', async (req: Request, res: Response) => {
    const requestId = makeRequestId();
    const configuredSecret = (process.env.AUTOMATION_CRON_SECRET || '').trim();
    const providedSecret = String(req.header('x-motionexa-cron-secret') || '').trim();
    if (!configuredSecret || configuredSecret.length < 16 || providedSecret !== configuredSecret) {
      res.status(401).json({
        requestId,
        error:
          'Unauthorized cron tick. Set AUTOMATION_CRON_SECRET (>=16 chars) in server secrets and pass x-motionexa-cron-secret header.',
      });
      return;
    }
    try {
      const tickRes = await runExternalCronTick();
      res.json({ requestId, ...tickRes });
    } catch (err) {
      res.status(500).json({
        requestId,
        ok: false,
        error: err instanceof Error ? err.message : 'Cron tick failed.',
      });
    }
  });

  // 9. Vite Dev Middleware or Production Static Files
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Motionexa OS build output not found. Run npm run build.');
      }
    });
  }

  // Boot the persistent server-side background automation worker immediately
  initAutomationWorkerOnBoot();

  app.listen(SERVER_PORT, '0.0.0.0', () => {
    console.log(`Motionexa OS full-stack server running on http://0.0.0.0:${SERVER_PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Motionexa OS server:', err);
  process.exit(1);
});
