import {
  commitClientMutations,
  getBearerHeaders,
  getReplayProtectedHeaders,
  type ClientMutation,
} from './agentApi';
import type {
  AutomationModuleKey,
  AutomationState,
  ClientRecord,
  DetailedConnectionStatus,
  EditorApplicationRecord,
  EditorCandidateRecord,
  InquiryRecord,
  LeadRecord,
  OutreachMessageRecord,
  ProjectRecord,
  ProspectResearchRecord,
  SuppressionEntryRecord,
} from '../types/os';

export interface LiveAutomationControl {
  moduleKey: AutomationModuleKey;
  status: AutomationState;
  enabled: boolean;
  autoSendGmail: boolean;
  allowInstagramReplies: boolean;
  dailyResearchLimit: number;
  dailyOutreachLimit: number;
  minQualifyScore: number;
  intervalMinutes: number;
  targetIndustry: string;
  targetCountry: string;
  requiredSkills: string;
  lastRunAt: string;
  nextRunAt: string;
  lastSummary: string;
  lastError: string;
  leadsDiscovered: number;
  qualifiedLeadsAdded: number;
  outreachSent: number;
  repliesReceived: number;
  editorsDiscovered: number;
  applicationsReceived: number;
  failedTasksCount: number;
  updatedBy: string;
  dailyResearchUsedToday: number;
  dailyOutreachUsedToday: number;
  inFlight: boolean;
  hasActiveTimer: boolean;
  lastStrategyId?: string;
  lastStrategyName?: string;
  totalRuns?: number;
  totalRetries?: number;
  avgDurationMs?: number;
}

export interface LiveAutomationRun {
  id: string;
  executionId?: string;
  moduleKey: AutomationModuleKey;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  trigger: 'manual_start' | 'scheduled_tick' | 'cron_tick' | 'boot_resume' | 'manual_stop' | 'stop_all';
  summary: string;
  errorMessage: string;
  metricsJson: string;
  startedAt: string;
  finishedAt: string;
  durationMs?: number;
  retries?: number;
  strategyId?: string;
  strategyName?: string;
  providerUsed?: string;
  triggeredByUid: string;
}

export interface StrategySnapshotItem {
  id: string;
  number: number;
  kind: 'client' | 'editor';
  category: string;
  name: string;
  description: string;
  recommendedService: string;
  preferredProviderHint: string;
  qualificationRate: number;
  priorityScore: number;
  performance: {
    strategyId: string;
    enabled: boolean;
    executions: number;
    queriesExecuted: number;
    sourcesFound: number;
    verifiedContactsOrPortfolios: number;
    qualifiedSaved: number;
    duplicatesSkipped: number;
    failures: number;
    emailsSent: number;
    repliesReceived: number;
    lastExecutedAt: string;
    lastQueryUsed: string;
    lastError: string;
  };
}

export interface StrategyRecommendationItem {
  strategyId: string;
  strategyName: string;
  category: string;
  reason: string;
  suggestedQuery: string;
}

export interface GmailOutreachTelemetryData {
  verifiedBusinessEmailsFound: number;
  emailsSentCount: number;
  emailsFailedCount: number;
  emailsSavedAsDraftsCount: number;
  repliesReceivedCount: number;
  interestedResponsesCount: number;
  unsubscribesDetectedCount: number;
  followUpsSentCount: number;
  gmailErrorsCount: number;
  lastGmailError: string;
  lastSentAt: string;
  lastTestEmailAt: string;
  lastTestEmailTo: string;
  lastTestEmailMessageId: string;
  lastTestEmailError: string;
}

export interface AutomationDashboardPayload {
  controls: Record<AutomationModuleKey, LiveAutomationControl>;
  totals: {
    leadsDiscovered: number;
    qualifiedLeadsAdded: number;
    outreachSent: number;
    repliesReceived: number;
    editorsDiscovered: number;
    applicationsReceived: number;
    failedTasksCount: number;
    activeModulesCount: number;
    totalJobsExecuted?: number;
    totalRetries?: number;
    avgExecutionDurationMs?: number;
    clientStrategiesUsed?: number;
    clientStrategiesTotal?: number;
    editorStrategiesUsed?: number;
    editorStrategiesTotal?: number;
    clientQueriesExecuted?: number;
    editorQueriesExecuted?: number;
    sourcesVerified?: number;
    pendingFollowUpsCount?: number;
  };
  recentRuns: LiveAutomationRun[];
  quota: {
    zeroBudgetMode: boolean;
    targetSpend: string;
    researchPaused: boolean;
    manualPaused: boolean;
    pauseReason: string;
    dailyConservationLimit: {
      utcDay: string;
      usedToday: number;
      maxPerDay: number;
      remainingToday: number;
      maxRunsPerMinute: number;
    };
    cacheStats: {
      entriesCount: number;
      hitsSaved: number;
      ttlHours: number;
    };
    geminiAnalysis: {
      requestsToday: number;
      exhausted: boolean;
      cooldownUntil: string;
      lastError: string;
    };
    providers: Array<{
      id: string;
      name: string;
      status: string;
      requestsToday: number;
      tierInfo: string;
    }>;
  };
  emailOutreachPaused?: boolean;
  emailOutreachPausedAt?: string;
  gmailTelemetry?: GmailOutreachTelemetryData;
  followUpQueue?: Array<{
    leadId: string;
    brandName: string;
    recipientEmail: string;
    followUpCount: number;
    nextFollowUpAt: string;
    stoppedReason: string;
  }>;
  strategies?: {
    client: StrategySnapshotItem[];
    editor: StrategySnapshotItem[];
    clientRecommendations: StrategyRecommendationItem[];
    editorRecommendations: StrategyRecommendationItem[];
  };
  workerRuntime?: {
    backgroundWorkerActive: boolean;
    workerStartedAt: string;
    heartbeatIntervalSeconds: number;
    statePersistenceMode: string;
    pendingOutboxCount: number;
    cronEndpoint: string;
    deploymentNote: string;
  };
  integrations: {
    gmailConnected: boolean;
    gmailStatus: DetailedConnectionStatus;
    gmailEmail: string;
    instagramConnected: boolean;
    instagramStatus: DetailedConnectionStatus;
    instagramHandle: string;
  };
  zeroBudgetGuard: {
    paidServicesBlocked: boolean;
    note: string;
  };
  pendingOutboxMutations?: ClientMutation[];
}

export interface AutomationWorkspacePayload {
  leads?: LeadRecord[];
  prospectResearch?: ProspectResearchRecord[];
  editorCandidates?: EditorCandidateRecord[];
  editorApplications?: EditorApplicationRecord[];
  clients?: ClientRecord[];
  projects?: ProjectRecord[];
  inquiries?: InquiryRecord[];
  outreachMessages?: OutreachMessageRecord[];
  suppressionList?: SuppressionEntryRecord[];
}

function serializeWorkspace(ws?: AutomationWorkspacePayload): Record<string, unknown> | undefined {
  if (!ws) return undefined;
  return {
    leads: ws.leads?.slice(0, 100).map((l) => ({
      id: l.id,
      brandName: l.brandName,
      website: l.website,
      businessEmail: l.businessEmail,
      outreachStatus: l.outreachStatus,
      unsubscribed: l.unsubscribed,
    })),
    prospectResearch: ws.prospectResearch?.slice(0, 100).map((p) => ({
      id: p.id,
      businessName: p.businessName,
      website: p.website,
      sourceUrl: p.sourceUrl,
      normalizedDomain: p.normalizedDomain,
    })),
    editorCandidates: ws.editorCandidates?.slice(0, 100).map((c) => ({
      id: c.id,
      fullName: c.fullName,
      normalizedPortfolioKey: c.normalizedPortfolioKey,
      portfolioUrl: c.portfolioUrl,
    })),
    editorApplications: ws.editorApplications?.slice(0, 60).map((a) => ({
      id: a.id,
      candidateId: a.candidateId,
      fullName: a.fullName,
      email: a.email,
      portfolioUrl: a.portfolioUrl,
      softwareSkills: a.softwareSkills,
      editingStyles: a.editingStyles,
      yearsExperience: a.yearsExperience,
      availabilityHoursPerWeek: a.availabilityHoursPerWeek,
      expectedRate: a.expectedRate,
      notes: a.notes,
      stage: a.stage,
    })),
    clients: ws.clients?.slice(0, 80).map((c) => ({
      id: c.id,
      clientName: c.clientName,
      email: c.email,
      company: c.company,
      status: c.status,
    })),
    projects: ws.projects?.slice(0, 80).map((p) => ({
      id: p.id,
      projectCode: p.projectCode,
      title: p.title,
      clientName: p.clientName,
      editorUid: p.editorUid,
      deadline: p.deadline,
      status: p.status,
      paymentStatus: p.paymentStatus,
      revisionsUsed: p.revisionsUsed,
      revisionLimit: p.revisionLimit,
    })),
    inquiries: ws.inquiries?.slice(0, 60).map((i) => ({
      id: i.id,
      fullName: i.fullName,
      email: i.email,
      companyOrPortfolio: i.companyOrPortfolio,
      serviceOrRole: i.serviceOrRole,
      message: i.message,
      status: i.status,
    })),
    outreachMessages: ws.outreachMessages?.slice(0, 150).map((m) => ({
      id: m.id,
      channel: m.channel,
      direction: m.direction,
      status: m.status,
      providerMessageId: m.providerMessageId,
      idempotencyKey: m.idempotencyKey,
      toAddress: m.toAddress,
      fromAddress: m.fromAddress,
    })),
    suppressionList: ws.suppressionList?.slice(0, 150).map((s) => ({
      id: s.id,
      channel: s.channel,
      identifier: s.identifier,
    })),
  };
}

async function safeCommitReturnedMutations(
  mutations: ClientMutation[] | undefined,
  requestId?: string
): Promise<void> {
  if (!Array.isArray(mutations) || mutations.length === 0) return;
  await commitClientMutations(mutations, {
    requestId,
    detectedRole: 'ceo',
    agentSlug: 'automation_control',
    agentName: 'Autonomous Automation Engine',
  });
}

export async function fetchAutomationStatus(): Promise<AutomationDashboardPayload> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/automation/status', { method: 'GET', headers });
  const data = (await res.json().catch(() => ({}))) as Partial<AutomationDashboardPayload> & {
    requestId?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to load automation status (HTTP ${res.status}).`);
  }
  // Automatically sync any background-worker outbox mutations into Firestore when CEO opens OS
  if (Array.isArray(data.pendingOutboxMutations) && data.pendingOutboxMutations.length > 0) {
    await safeCommitReturnedMutations(data.pendingOutboxMutations, data.requestId).catch(() => {});
  }
  return data as AutomationDashboardPayload;
}

export async function saveAutomationConfig(
  moduleKey: AutomationModuleKey,
  patch: Partial<{
    autoSendGmail: boolean;
    allowInstagramReplies: boolean;
    dailyResearchLimit: number;
    dailyOutreachLimit: number;
    minQualifyScore: number;
    intervalMinutes: number;
    targetIndustry: string;
    targetCountry: string;
    requiredSkills: string;
  }>
): Promise<AutomationDashboardPayload> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/automation/config', {
    method: 'POST',
    headers,
    body: JSON.stringify({ moduleKey, ...patch }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    requestId?: string;
    dashboard?: AutomationDashboardPayload;
    clientMutations?: ClientMutation[];
    error?: string;
  };
  if (!res.ok || !data.dashboard) {
    throw new Error(data.error || `Failed to save automation settings (HTTP ${res.status}).`);
  }
  await safeCommitReturnedMutations(data.clientMutations, data.requestId);
  return data.dashboard;
}

export async function startAutomation(
  moduleKey: AutomationModuleKey,
  workspace?: AutomationWorkspacePayload
): Promise<{
  ok: boolean;
  message: string;
  dashboard: AutomationDashboardPayload;
}> {
  const headers = await getReplayProtectedHeaders();
  const res = await fetch('/api/automation/start', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      moduleKey,
      workspace: serializeWorkspace(workspace),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    requestId?: string;
    ok?: boolean;
    message?: string;
    error?: string;
    dashboard?: AutomationDashboardPayload;
    clientMutations?: ClientMutation[];
  };
  await safeCommitReturnedMutations(data.clientMutations, data.requestId);
  if (!res.ok || !data.ok) {
    const errMessage = data.message || data.error || `Automation start failed (HTTP ${res.status}).`;
    if (data.dashboard) {
      return { ok: false, message: errMessage, dashboard: data.dashboard };
    }
    throw new Error(errMessage);
  }
  return {
    ok: true,
    message: data.message || 'Automation verified and RUNNING.',
    dashboard: data.dashboard!,
  };
}

export async function startBothAutomationsApi(
  workspace?: AutomationWorkspacePayload
): Promise<{
  ok: boolean;
  message: string;
  dashboard: AutomationDashboardPayload;
}> {
  const headers = await getReplayProtectedHeaders();
  const res = await fetch('/api/automation/start-both', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      workspace: serializeWorkspace(workspace),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    requestId?: string;
    ok?: boolean;
    message?: string;
    error?: string;
    dashboard?: AutomationDashboardPayload;
    clientMutations?: ClientMutation[];
  };
  await safeCommitReturnedMutations(data.clientMutations, data.requestId);
  if (!data.dashboard) {
    throw new Error(data.error || data.message || `AUTOMATE BOTH failed (HTTP ${res.status}).`);
  }
  return {
    ok: Boolean(data.ok),
    message: data.message || data.error || 'AUTOMATE BOTH executed.',
    dashboard: data.dashboard,
  };
}

export async function stopAutomation(
  moduleKey: AutomationModuleKey,
  workspace?: AutomationWorkspacePayload
): Promise<{
  ok: boolean;
  message: string;
  cancelledDraftsCount: number;
  dashboard: AutomationDashboardPayload;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/automation/stop', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      moduleKey,
      workspace: serializeWorkspace(workspace),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    requestId?: string;
    ok?: boolean;
    message?: string;
    error?: string;
    cancelledDraftsCount?: number;
    dashboard?: AutomationDashboardPayload;
    clientMutations?: ClientMutation[];
  };
  await safeCommitReturnedMutations(data.clientMutations, data.requestId);
  if (!res.ok || !data.dashboard) {
    throw new Error(data.error || `Failed to stop automation (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    message: data.message || 'Automation stopped.',
    cancelledDraftsCount: data.cancelledDraftsCount || 0,
    dashboard: data.dashboard,
  };
}

export async function stopAllAutomationsApi(
  workspace?: AutomationWorkspacePayload
): Promise<{
  ok: boolean;
  message: string;
  totalCancelledDrafts: number;
  dashboard: AutomationDashboardPayload;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/automation/stop-all', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      workspace: serializeWorkspace(workspace),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    requestId?: string;
    ok?: boolean;
    message?: string;
    error?: string;
    totalCancelledDrafts?: number;
    dashboard?: AutomationDashboardPayload;
    clientMutations?: ClientMutation[];
  };
  await safeCommitReturnedMutations(data.clientMutations, data.requestId);
  if (!res.ok || !data.dashboard) {
    throw new Error(data.error || `Failed to stop all automations (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    message: data.message || 'All automations stopped.',
    totalCancelledDrafts: data.totalCancelledDrafts || 0,
    dashboard: data.dashboard,
  };
}

export async function toggleEmailOutreachApi(paused: boolean): Promise<{
  ok: boolean;
  message: string;
  dashboard: AutomationDashboardPayload;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/automation/email-toggle', {
    method: 'POST',
    headers,
    body: JSON.stringify({ paused }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
    dashboard?: AutomationDashboardPayload;
  };
  if (!res.ok || !data.dashboard) {
    throw new Error(data.error || `Failed to toggle email outreach (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    message: data.message || (paused ? 'Instant Gmail sending paused.' : 'Instant Gmail sending resumed.'),
    dashboard: data.dashboard,
  };
}

export async function toggleStrategyApi(
  strategyId: string,
  enabled: boolean
): Promise<AutomationDashboardPayload> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/automation/strategies/toggle', {
    method: 'POST',
    headers,
    body: JSON.stringify({ strategyId, enabled }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    dashboard?: AutomationDashboardPayload;
  };
  if (!res.ok || !data.dashboard) {
    throw new Error(data.error || `Failed to toggle strategy (HTTP ${res.status}).`);
  }
  return data.dashboard;
}

export async function sendGmailTestEmailApi(targetEmail?: string): Promise<{
  ok: boolean;
  message: string;
  providerMessageId?: string;
  dashboard?: AutomationDashboardPayload;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/gmail/test-send', {
    method: 'POST',
    headers,
    body: JSON.stringify({ targetEmail }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
    providerMessageId?: string;
    dashboard?: AutomationDashboardPayload;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    message: data.message || data.error || `Test email request returned HTTP ${res.status}.`,
    providerMessageId: data.providerMessageId,
    dashboard: data.dashboard,
  };
}
