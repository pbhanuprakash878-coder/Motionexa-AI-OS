import { Type, type Schema } from '@google/genai';
import {
  addToDedupeIndex,
  appendDurableRunRecord,
  drainPendingOutboxMutations,
  enqueuePendingOutboxMutations,
  loadAutomationDiskState,
  recordStrategyExecutionOutcome,
  rolloverModuleDailyCounters,
  saveAutomationDiskState,
  type AutomationModuleId,
  type DurableAutomationRunRecord,
  type FollowUpTrackerEntry,
} from './automationStore.ts';
import {
  clampNum,
  fsCreateDoc,
  fsGetDoc,
  fsListCollection,
  fsPatchDoc,
  isPermissionDeniedError,
  makeSafeDocId,
  sanitizeStr,
  type ClientMutation,
} from './firestoreRest.ts';
import { runStructuredGemini } from './geminiClient.ts';
import {
  getGmailStatusSummary,
  sendApprovedGmailEmail,
  syncRecentGmailMessages,
} from './gmailService.ts';
import {
  getInstagramStatusSummary,
  syncInstagramConversations,
} from './instagramService.ts';
import { logAgentError, logAgentEvent } from './logger.ts';
import { runClientAcquisitionResearch } from './research/clientAcquisitionAgent.ts';
import { runEditorRecruitmentResearch } from './research/editorRecruitmentAgent.ts';
import {
  getResearchQuotaStatusPayload,
  normalizeDomain,
  normalizePortfolioKey,
} from './research/searchProviders.ts';
import {
  buildAdaptiveQueriesForStrategy,
  buildAdaptiveRecommendations,
  buildStrategySnapshots,
  getStrategyById,
  selectAdaptiveStrategy,
  type ResearchStrategyDefinition,
} from './research/strategyPlanner.ts';
import { getPrimaryAgencyEmail } from './tokenVault.ts';

export type AutomationModuleKey =
  | 'leads'
  | 'hiring'
  | 'client_communication'
  | 'project_management';

export type AutomationState = 'OFF' | 'STARTING' | 'RUNNING';

export const AUTOMATION_MODULES: readonly AutomationModuleKey[] = [
  'leads',
  'hiring',
  'client_communication',
  'project_management',
] as const;

export interface AutomationControlState {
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
  // Runtime & extended durable telemetry
  dailyResearchUsedToday: number;
  dailyOutreachUsedToday: number;
  inFlight: boolean;
  hasActiveTimer: boolean;
  lastStrategyId: string;
  lastStrategyName: string;
  totalRuns: number;
  totalRetries: number;
  avgDurationMs: number;
}

export interface AutomationRunSummary {
  id: string;
  executionId: string;
  moduleKey: AutomationModuleKey;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  trigger: 'manual_start' | 'scheduled_tick' | 'cron_tick' | 'boot_resume' | 'manual_stop' | 'stop_all';
  summary: string;
  errorMessage: string;
  metricsJson: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  retries: number;
  strategyId: string;
  strategyName: string;
  providerUsed: string;
  triggeredByUid: string;
}

export interface AutomationWorkspaceSnapshot {
  leads?: Array<Record<string, unknown> & { id: string }>;
  prospectResearch?: Array<Record<string, unknown> & { id: string }>;
  editorCandidates?: Array<Record<string, unknown> & { id: string }>;
  editorApplications?: Array<Record<string, unknown> & { id: string }>;
  clients?: Array<Record<string, unknown> & { id: string }>;
  projects?: Array<Record<string, unknown> & { id: string }>;
  inquiries?: Array<Record<string, unknown> & { id: string }>;
  outreachMessages?: Array<Record<string, unknown> & { id: string }>;
  suppressionList?: Array<Record<string, unknown> & { id: string }>;
  controls?: Array<Record<string, unknown> & { id?: string }>;
}

interface CeoRuntimeSession {
  uid: string;
  name: string;
  idToken: string;
  refreshedAtMs: number;
}

function toStoreId(key: AutomationModuleKey): AutomationModuleId {
  if (key === 'client_communication') return 'communication';
  if (key === 'project_management') return 'projects';
  return key;
}

function fromStoreId(id: AutomationModuleId): AutomationModuleKey {
  if (id === 'communication') return 'client_communication';
  if (id === 'projects') return 'project_management';
  return id;
}

const DEFAULT_CONTROL_TEMPLATES: Record<
  AutomationModuleKey,
  Omit<
    AutomationControlState,
    | 'updatedBy'
    | 'dailyResearchUsedToday'
    | 'dailyOutreachUsedToday'
    | 'inFlight'
    | 'hasActiveTimer'
    | 'lastStrategyId'
    | 'lastStrategyName'
    | 'totalRuns'
    | 'totalRetries'
    | 'avgDurationMs'
  >
> = {
  leads: {
    moduleKey: 'leads',
    status: 'OFF',
    enabled: false,
    autoSendGmail: true, // Authorized by CEO: sends immediately when contact.motionexa@gmail.com is live-connected & not paused
    allowInstagramReplies: false,
    dailyResearchLimit: 12,
    dailyOutreachLimit: 25,
    minQualifyScore: 55,
    intervalMinutes: 30,
    targetIndustry: 'YouTubers & Podcasters',
    targetCountry: 'Global',
    requiredSkills: '',
    lastRunAt: '',
    nextRunAt: '',
    lastSummary:
      'Automation is OFF. Click AUTOMATE LEADS to start autonomous 40-strategy discovery and instant verified Gmail outreach.',
    lastError: '',
    leadsDiscovered: 0,
    qualifiedLeadsAdded: 0,
    outreachSent: 0,
    repliesReceived: 0,
    editorsDiscovered: 0,
    applicationsReceived: 0,
    failedTasksCount: 0,
  },
  hiring: {
    moduleKey: 'hiring',
    status: 'OFF',
    enabled: false,
    autoSendGmail: true,
    allowInstagramReplies: false,
    dailyResearchLimit: 10,
    dailyOutreachLimit: 20,
    minQualifyScore: 55,
    intervalMinutes: 45,
    targetIndustry: '',
    targetCountry: 'Global / Remote',
    requiredSkills: 'Short-form video editing, Premiere Pro, After Effects, Motion Graphics',
    lastRunAt: '',
    nextRunAt: '',
    lastSummary:
      'Automation is OFF. Click AUTOMATE HIRING to start autonomous 30-strategy portfolio discovery and candidate evaluation.',
    lastError: '',
    leadsDiscovered: 0,
    qualifiedLeadsAdded: 0,
    outreachSent: 0,
    repliesReceived: 0,
    editorsDiscovered: 0,
    applicationsReceived: 0,
    failedTasksCount: 0,
  },
  client_communication: {
    moduleKey: 'client_communication',
    status: 'OFF',
    enabled: false,
    autoSendGmail: false,
    allowInstagramReplies: false,
    dailyResearchLimit: 6,
    dailyOutreachLimit: 20,
    minQualifyScore: 60,
    intervalMinutes: 30,
    targetIndustry: '',
    targetCountry: 'Global',
    requiredSkills: '',
    lastRunAt: '',
    nextRunAt: '',
    lastSummary:
      'Automation is OFF. Activate to sync Gmail/Instagram replies, triage inquiries, and prepare client drafts.',
    lastError: '',
    leadsDiscovered: 0,
    qualifiedLeadsAdded: 0,
    outreachSent: 0,
    repliesReceived: 0,
    editorsDiscovered: 0,
    applicationsReceived: 0,
    failedTasksCount: 0,
  },
  project_management: {
    moduleKey: 'project_management',
    status: 'OFF',
    enabled: false,
    autoSendGmail: false,
    allowInstagramReplies: false,
    dailyResearchLimit: 6,
    dailyOutreachLimit: 10,
    minQualifyScore: 60,
    intervalMinutes: 60,
    targetIndustry: '',
    targetCountry: 'Global',
    requiredSkills: '',
    lastRunAt: '',
    nextRunAt: '',
    lastSummary:
      'Automation is OFF. Activate to audit project deadlines, revision caps, and editor assignments.',
    lastError: '',
    leadsDiscovered: 0,
    qualifiedLeadsAdded: 0,
    outreachSent: 0,
    repliesReceived: 0,
    editorsDiscovered: 0,
    applicationsReceived: 0,
    failedTasksCount: 0,
  },
};

const controlsMap = new Map<AutomationModuleKey, AutomationControlState>();
const abortFlags = new Map<AutomationModuleKey, boolean>();
const sentDedupeKeysToday = new Set<string>();
let currentUtcDay = new Date().toISOString().slice(0, 10);
let activeCeoSession: CeoRuntimeSession | null = null;
let hydratedFromFirestore = false;
let workerHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
let workerStartedAtIso = '';

function syncControlToDisk(ctrl: AutomationControlState): void {
  const disk = loadAutomationDiskState();
  const sId = toStoreId(ctrl.moduleKey);
  const mod = disk.modules[sId];
  mod.status = ctrl.status;
  mod.enabled = ctrl.enabled;
  mod.cadenceMinutes = ctrl.intervalMinutes;
  mod.dailyLimit = ctrl.dailyResearchLimit;
  mod.usedToday = ctrl.dailyResearchUsedToday;
  mod.utcDay = currentUtcDay;
  mod.autoSendGmail = ctrl.autoSendGmail;
  mod.lastRunAt = ctrl.lastRunAt;
  mod.nextRunAt = ctrl.nextRunAt;
  mod.lastSummary = ctrl.lastSummary;
  mod.lastError = ctrl.lastError;
  mod.totalRuns = ctrl.totalRuns;
  mod.failedRuns = ctrl.failedTasksCount;
  mod.totalRetries = ctrl.totalRetries;
  mod.itemsDiscovered = ctrl.moduleKey === 'hiring' ? ctrl.editorsDiscovered : ctrl.leadsDiscovered;
  mod.itemsQualified = ctrl.qualifiedLeadsAdded;
  mod.outreachSent = ctrl.outreachSent;
  mod.repliesReceived = ctrl.repliesReceived;
  mod.applicationsTracked = ctrl.applicationsReceived;
  mod.lastStrategyId = ctrl.lastStrategyId;
  mod.lastStrategyName = ctrl.lastStrategyName;
  saveAutomationDiskState(disk);
}

function hydrateControlsFromDisk(): void {
  const disk = loadAutomationDiskState();
  rolloverModuleDailyCounters(disk);

  for (const key of AUTOMATION_MODULES) {
    const tpl = DEFAULT_CONTROL_TEMPLATES[key];
    const mod = disk.modules[toStoreId(key)];
    const avgDurationMs =
      mod.totalRuns > 0 ? Math.round(mod.totalDurationMs / mod.totalRuns) : 0;

    controlsMap.set(key, {
      ...tpl,
      status: mod.enabled && mod.status === 'RUNNING' ? 'RUNNING' : 'OFF',
      enabled: Boolean(mod.enabled && mod.status === 'RUNNING'),
      autoSendGmail: mod.autoSendGmail,
      dailyResearchLimit: clampNum(mod.dailyLimit || tpl.dailyResearchLimit, 1, 50),
      intervalMinutes: clampNum(mod.cadenceMinutes || tpl.intervalMinutes, 5, 1440),
      lastRunAt: mod.lastRunAt || '',
      nextRunAt: mod.enabled && mod.status === 'RUNNING' ? mod.nextRunAt || new Date(Date.now() + 60_000).toISOString() : '',
      lastSummary: mod.lastSummary || tpl.lastSummary,
      lastError: mod.lastError || '',
      leadsDiscovered: key === 'leads' ? mod.itemsDiscovered : 0,
      qualifiedLeadsAdded: key === 'leads' ? mod.itemsQualified : 0,
      outreachSent: mod.outreachSent || 0,
      repliesReceived: mod.repliesReceived || 0,
      editorsDiscovered: key === 'hiring' ? mod.itemsDiscovered : 0,
      applicationsReceived: key === 'hiring' ? mod.applicationsTracked : 0,
      failedTasksCount: mod.failedRuns || 0,
      updatedBy: disk.lastOwnerUid || 'system',
      dailyResearchUsedToday: mod.utcDay === currentUtcDay ? mod.usedToday || 0 : 0,
      dailyOutreachUsedToday: 0,
      inFlight: false,
      hasActiveTimer: Boolean(workerHeartbeatTimer),
      lastStrategyId: mod.lastStrategyId || '',
      lastStrategyName: mod.lastStrategyName || '',
      totalRuns: mod.totalRuns || 0,
      totalRetries: mod.totalRetries || 0,
      avgDurationMs,
    });
    abortFlags.set(key, false);
  }
}

hydrateControlsFromDisk();

function rolloverDailyAutomationCounters(): void {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== currentUtcDay) {
    currentUtcDay = today;
    sentDedupeKeysToday.clear();
    for (const ctrl of controlsMap.values()) {
      ctrl.dailyResearchUsedToday = 0;
      ctrl.dailyOutreachUsedToday = 0;
    }
    const disk = loadAutomationDiskState();
    rolloverModuleDailyCounters(disk);
  }
}

export function isValidAutomationModule(value: unknown): value is AutomationModuleKey {
  return (
    typeof value === 'string' &&
    (AUTOMATION_MODULES as readonly string[]).includes(value)
  );
}

export function isAutomationModuleRunning(moduleKey: AutomationModuleKey): boolean {
  const ctrl = controlsMap.get(moduleKey);
  return Boolean(ctrl && ctrl.status === 'RUNNING' && ctrl.enabled);
}

export function refreshCeoRuntimeSession(params: {
  uid: string;
  name: string;
  idToken: string;
}): void {
  activeCeoSession = {
    uid: params.uid,
    name: params.name,
    idToken: params.idToken,
    refreshedAtMs: Date.now(),
  };
  const disk = loadAutomationDiskState();
  disk.lastOwnerUid = params.uid;
  disk.lastOwnerName = params.name || 'CEO';
  saveAutomationDiskState(disk);
}

function getLiveIdTokenIfFresh(): string {
  if (!activeCeoSession) return '';
  if (Date.now() - activeCeoSession.refreshedAtMs > 52 * 60 * 1000) return '';
  return activeCeoSession.idToken;
}

/**
 * Starts the persistent server-side background worker loop on boot.
 * Restores any modules that were persisted as RUNNING before server restart.
 * Works independently even when the browser is closed (stores mutations in durable outbox
 * if Firebase ID token is >52m old, syncing seamlessly when CEO returns).
 */
export function initAutomationWorkerOnBoot(): void {
  if (workerHeartbeatTimer) return;
  workerStartedAtIso = new Date().toISOString();
  hydrateControlsFromDisk();

  // Check every 30s whether any RUNNING module is due for its next background cycle
  workerHeartbeatTimer = setInterval(() => {
    void processDueBackgroundModules('scheduled_tick');
  }, 30_000);

  if (typeof workerHeartbeatTimer.unref === 'function') {
    workerHeartbeatTimer.unref();
  }

  // If any modules were persisted RUNNING across a restart, schedule a boot check in 8s
  const resumed = AUTOMATION_MODULES.filter((m) => isAutomationModuleRunning(m));
  if (resumed.length > 0) {
    console.log(
      `[Motionexa Automation Worker] Restored persistent RUNNING modules from disk: ${resumed.join(', ')}`
    );
    const bootTimer = setTimeout(() => {
      void processDueBackgroundModules('boot_resume');
    }, 8_000);
    if (typeof bootTimer.unref === 'function') bootTimer.unref();
  }
}

async function processDueBackgroundModules(
  trigger: 'scheduled_tick' | 'cron_tick' | 'boot_resume'
): Promise<Array<{ moduleKey: AutomationModuleKey; ok: boolean; summary: string }>> {
  rolloverDailyAutomationCounters();
  const nowMs = Date.now();
  const results: Array<{ moduleKey: AutomationModuleKey; ok: boolean; summary: string }> = [];
  const disk = loadAutomationDiskState();

  for (const moduleKey of AUTOMATION_MODULES) {
    const ctrl = controlsMap.get(moduleKey)!;
    if (ctrl.status !== 'RUNNING' || !ctrl.enabled) continue;
    if (ctrl.inFlight) continue;

    const nextDueMs = ctrl.nextRunAt ? Date.parse(ctrl.nextRunAt) : 0;
    const isDue = trigger === 'cron_tick' ? true : !nextDueMs || Number.isNaN(nextDueMs) || nowMs >= nextDueMs;
    if (!isDue) continue;

    // Respect daily limits safely without killing persistent RUNNING state
    if (
      (moduleKey === 'leads' || moduleKey === 'hiring') &&
      ctrl.dailyResearchUsedToday >= ctrl.dailyResearchLimit
    ) {
      ctrl.lastSummary = `Daily limit reached (${ctrl.dailyResearchUsedToday}/${ctrl.dailyResearchLimit}). Waiting cleanly until UTC midnight rollover (₹0 budget protected).`;
      ctrl.nextRunAt = getNextUtcMidnightIso();
      syncControlToDisk(ctrl);
      continue;
    }

    const quota = getResearchQuotaStatusPayload();
    if (
      (moduleKey === 'leads' || moduleKey === 'hiring') &&
      (quota.researchPaused || quota.dailyConservationLimit.remainingToday <= 0)
    ) {
      ctrl.lastSummary =
        quota.pauseReason ||
        'Free-tier daily research quota reached. Paused safely at ₹0 spend until quota resets.';
      ctrl.nextRunAt = new Date(Date.now() + 30 * 60_000).toISOString();
      syncControlToDisk(ctrl);
      continue;
    }

    const actorUid = activeCeoSession?.uid || disk.lastOwnerUid || 'ceo_worker';
    const actorName = activeCeoSession?.name || disk.lastOwnerName || 'Motionexa Automation Worker';
    const idToken = getLiveIdTokenIfFresh();

    const outcome = await executeModuleWork({
      moduleKey,
      trigger,
      actorUid,
      actorName,
      idToken,
    });
    results.push({
      moduleKey,
      ok: outcome.ok,
      summary: outcome.ok ? outcome.control.lastSummary : outcome.errorMessage || 'Failed',
    });
  }

  return results;
}

export async function runExternalCronTick(): Promise<{
  ok: boolean;
  executedCount: number;
  results: Array<{ moduleKey: AutomationModuleKey; ok: boolean; summary: string }>;
}> {
  const results = await processDueBackgroundModules('cron_tick');
  return {
    ok: true,
    executedCount: results.length,
    results,
  };
}

function getNextUtcMidnightIso(): string {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 5, 0));
  return next.toISOString();
}

function toFirestoreControlFields(
  ctrl: AutomationControlState,
  actorUid: string
): Record<string, unknown> {
  return {
    moduleKey: ctrl.moduleKey,
    status: ctrl.status,
    enabled: ctrl.enabled,
    autoSendGmail: Boolean(ctrl.autoSendGmail),
    allowInstagramReplies: Boolean(ctrl.allowInstagramReplies),
    dailyResearchLimit: clampNum(ctrl.dailyResearchLimit, 1, 20),
    dailyOutreachLimit: clampNum(ctrl.dailyOutreachLimit, 1, 50),
    minQualifyScore: clampNum(ctrl.minQualifyScore, 0, 100),
    intervalMinutes: clampNum(ctrl.intervalMinutes, 15, 1440),
    targetIndustry: sanitizeStr(ctrl.targetIndustry, 120),
    targetCountry: sanitizeStr(ctrl.targetCountry, 80),
    requiredSkills: sanitizeStr(ctrl.requiredSkills, 300),
    lastRunAt: sanitizeStr(ctrl.lastRunAt, 40),
    nextRunAt: sanitizeStr(ctrl.nextRunAt, 40),
    lastSummary: sanitizeStr(ctrl.lastSummary, 1000),
    lastError: sanitizeStr(ctrl.lastError, 500),
    leadsDiscovered: clampNum(ctrl.leadsDiscovered, 0, 1000000),
    qualifiedLeadsAdded: clampNum(ctrl.qualifiedLeadsAdded, 0, 1000000),
    outreachSent: clampNum(ctrl.outreachSent, 0, 1000000),
    repliesReceived: clampNum(ctrl.repliesReceived, 0, 1000000),
    editorsDiscovered: clampNum(ctrl.editorsDiscovered, 0, 1000000),
    applicationsReceived: clampNum(ctrl.applicationsReceived, 0, 1000000),
    failedTasksCount: clampNum(ctrl.failedTasksCount, 0, 1000000),
    updatedBy: sanitizeStr(actorUid, 128),
  };
}

async function persistControlDoc(
  ctrl: AutomationControlState,
  actorUid: string,
  idToken: string
): Promise<ClientMutation[]> {
  syncControlToDisk(ctrl);
  const fields = toFirestoreControlFields(ctrl, actorUid);
  const fallbackMut: ClientMutation = {
    op: 'set',
    collection: 'automationControls',
    docId: ctrl.moduleKey,
    data: fields,
    serverTimeFields: ['createdAt', 'updatedAt'],
  };

  if (!idToken || idToken.trim().length < 20) {
    enqueuePendingOutboxMutations([fallbackMut]);
    return [fallbackMut];
  }

  try {
    const existing = await fsGetDoc('automationControls', ctrl.moduleKey, idToken);
    if (existing) {
      const updatePayload = { ...fields };
      delete updatePayload.moduleKey;
      await fsPatchDoc('automationControls', ctrl.moduleKey, updatePayload, ['updatedAt'], idToken);
    } else {
      await fsCreateDoc(
        'automationControls',
        ctrl.moduleKey,
        fields,
        ['createdAt', 'updatedAt'],
        idToken
      );
    }
    return [];
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return [fallbackMut];
    }
    return [fallbackMut];
  }
}

async function persistMutationsServerFirst(
  mutations: ClientMutation[],
  idToken: string,
  isBackgroundTick: boolean
): Promise<ClientMutation[]> {
  if (!mutations.length) return [];
  if (!idToken || idToken.trim().length < 20) {
    enqueuePendingOutboxMutations(mutations);
    return isBackgroundTick ? [] : mutations;
  }

  const pending: ClientMutation[] = [];
  for (let i = 0; i < mutations.length; i++) {
    const m = mutations[i];
    try {
      if (m.op === 'set') {
        await fsCreateDoc(m.collection, m.docId, m.data, m.serverTimeFields, idToken);
      } else {
        await fsPatchDoc(m.collection, m.docId, m.data, m.serverTimeFields, idToken);
      }
    } catch {
      pending.push(...mutations.slice(i));
      break;
    }
  }

  if (pending.length > 0 && isBackgroundTick) {
    enqueuePendingOutboxMutations(pending);
    return [];
  }
  return pending;
}

function makeRunMutation(run: AutomationRunSummary): ClientMutation {
  const firestoreTrigger =
    run.trigger === 'cron_tick' || run.trigger === 'boot_resume'
      ? 'scheduled_tick'
      : run.trigger;
  return {
    op: 'set',
    collection: 'automationRuns',
    docId: run.id,
    data: {
      moduleKey: run.moduleKey,
      status: run.status,
      trigger: firestoreTrigger,
      summary: sanitizeStr(run.summary, 1000),
      errorMessage: sanitizeStr(run.errorMessage, 500),
      metricsJson: sanitizeStr(run.metricsJson, 1500),
      startedAt: sanitizeStr(run.startedAt, 40),
      finishedAt: sanitizeStr(run.finishedAt, 40),
      triggeredByUid: sanitizeStr(run.triggeredByUid, 128),
    },
    serverTimeFields: ['createdAt'],
  };
}

function mapDiskRunToSummary(r: DurableAutomationRunRecord): AutomationRunSummary {
  return {
    id: r.id,
    executionId: r.executionId,
    moduleKey: fromStoreId(r.moduleId),
    status: r.status,
    trigger: 'scheduled_tick',
    summary: r.summary,
    errorMessage: r.errorMessage,
    metricsJson: JSON.stringify({
      strategyId: r.strategyId,
      strategyName: r.strategyName,
      provider: r.providerUsed,
      queriesExecuted: r.queriesExecuted.length,
      sourcesVerified: r.sourcesVerified,
      itemsDiscovered: r.itemsDiscovered,
      itemsQualified: r.itemsQualified,
      duplicatesSkipped: r.duplicatesSkipped,
      outreachSent: r.outreachSent,
      draftsSaved: r.draftsSaved,
      repliesSynced: r.repliesSynced,
      durationMs: r.durationMs,
      retries: r.retries,
    }),
    startedAt: r.startedAt,
    finishedAt: r.completedAt,
    durationMs: r.durationMs,
    retries: r.retries,
    strategyId: r.strategyId,
    strategyName: r.strategyName,
    providerUsed: r.providerUsed,
    triggeredByUid: r.triggeredBy,
  };
}

/**
 * Hydrates persisted automation settings & cumulative counters from Firestore once per server lifecycle,
 * while preserving durable disk RUNNING states restored by initAutomationWorkerOnBoot().
 */
export async function hydrateAutomationControlsFromFirestore(
  actorUid: string,
  idToken: string
): Promise<void> {
  if (hydratedFromFirestore) return;
  try {
    const docs = await fsListCollection<Record<string, unknown>>('automationControls', idToken, 10);
    for (const d of docs) {
      const key = String(d.moduleKey || d.id || '');
      if (!isValidAutomationModule(key)) continue;
      const current = controlsMap.get(key)!;
      if (typeof d.autoSendGmail === 'boolean') current.autoSendGmail = d.autoSendGmail;
      if (typeof d.allowInstagramReplies === 'boolean') {
        current.allowInstagramReplies = d.allowInstagramReplies;
      }
      if (d.dailyResearchLimit !== undefined) {
        current.dailyResearchLimit = clampNum(d.dailyResearchLimit, 1, 20);
      }
      if (d.dailyOutreachLimit !== undefined) {
        current.dailyOutreachLimit = clampNum(d.dailyOutreachLimit, 1, 50);
      }
      if (d.minQualifyScore !== undefined) {
        current.minQualifyScore = clampNum(d.minQualifyScore, 0, 100);
      }
      if (d.intervalMinutes !== undefined) {
        current.intervalMinutes = clampNum(d.intervalMinutes, 15, 1440);
      }
      if (typeof d.targetIndustry === 'string' && d.targetIndustry) {
        current.targetIndustry = d.targetIndustry.slice(0, 120);
      }
      if (typeof d.targetCountry === 'string' && d.targetCountry) {
        current.targetCountry = d.targetCountry.slice(0, 80);
      }
      if (typeof d.requiredSkills === 'string' && d.requiredSkills) {
        current.requiredSkills = d.requiredSkills.slice(0, 300);
      }
      current.leadsDiscovered = Math.max(current.leadsDiscovered, clampNum(d.leadsDiscovered ?? 0, 0, 1000000));
      current.qualifiedLeadsAdded = Math.max(current.qualifiedLeadsAdded, clampNum(d.qualifiedLeadsAdded ?? 0, 0, 1000000));
      current.outreachSent = Math.max(current.outreachSent, clampNum(d.outreachSent ?? 0, 0, 1000000));
      current.repliesReceived = Math.max(current.repliesReceived, clampNum(d.repliesReceived ?? 0, 0, 1000000));
      current.editorsDiscovered = Math.max(current.editorsDiscovered, clampNum(d.editorsDiscovered ?? 0, 0, 1000000));
      current.applicationsReceived = Math.max(current.applicationsReceived, clampNum(d.applicationsReceived ?? 0, 0, 1000000));
      current.failedTasksCount = Math.max(current.failedTasksCount, clampNum(d.failedTasksCount ?? 0, 0, 1000000));
      current.updatedBy = sanitizeStr(d.updatedBy || actorUid, 128);
      syncControlToDisk(current);
    }
    hydratedFromFirestore = true;
  } catch {
    // Non-fatal: durable disk state stays authoritative
  }
}

export function setEmailOutreachPaused(paused: boolean): {
  emailOutreachPaused: boolean;
  emailOutreachPausedAt: string;
} {
  const disk = loadAutomationDiskState();
  disk.emailOutreachPaused = Boolean(paused);
  disk.emailOutreachPausedAt = paused ? new Date().toISOString() : '';
  saveAutomationDiskState(disk);
  return {
    emailOutreachPaused: disk.emailOutreachPaused,
    emailOutreachPausedAt: disk.emailOutreachPausedAt,
  };
}

export function toggleStrategyEnabled(strategyId: string, enabled: boolean): {
  ok: boolean;
  strategyId: string;
  enabled: boolean;
} {
  const def = getStrategyById(strategyId);
  if (!def) {
    throw new Error(`Unknown discovery strategy "${strategyId}".`);
  }
  const disk = loadAutomationDiskState();
  if (disk.strategies[strategyId]) {
    disk.strategies[strategyId].enabled = Boolean(enabled);
    saveAutomationDiskState(disk);
  }
  return { ok: true, strategyId, enabled: Boolean(enabled) };
}

export function recordGmailTestEmailResult(params: {
  ok: boolean;
  toAddress: string;
  providerMessageId?: string;
  errorMessage?: string;
}): void {
  const disk = loadAutomationDiskState();
  disk.gmailTelemetry.lastTestEmailAt = new Date().toISOString();
  disk.gmailTelemetry.lastTestEmailTo = params.toAddress;
  if (params.ok) {
    disk.gmailTelemetry.lastTestEmailMessageId = params.providerMessageId || '';
    disk.gmailTelemetry.lastTestEmailError = '';
  } else {
    disk.gmailTelemetry.lastTestEmailError = (params.errorMessage || 'Test send failed').slice(0, 260);
    disk.gmailTelemetry.gmailErrorsCount += 1;
    disk.gmailTelemetry.lastGmailError = disk.gmailTelemetry.lastTestEmailError;
  }
  saveAutomationDiskState(disk);
}

export function getAutomationDashboardStatus(options?: { drainOutbox?: boolean }) {
  rolloverDailyAutomationCounters();
  const disk = loadAutomationDiskState();
  const controls: Record<AutomationModuleKey, AutomationControlState> = {
    leads: { ...controlsMap.get('leads')!, hasActiveTimer: Boolean(workerHeartbeatTimer) },
    hiring: { ...controlsMap.get('hiring')!, hasActiveTimer: Boolean(workerHeartbeatTimer) },
    client_communication: {
      ...controlsMap.get('client_communication')!,
      hasActiveTimer: Boolean(workerHeartbeatTimer),
    },
    project_management: {
      ...controlsMap.get('project_management')!,
      hasActiveTimer: Boolean(workerHeartbeatTimer),
    },
  };

  const quota = getResearchQuotaStatusPayload();
  const gmail = getGmailStatusSummary();
  const instagram = getInstagramStatusSummary();

  const clientStrategies = buildStrategySnapshots('client', disk.strategies);
  const editorStrategies = buildStrategySnapshots('editor', disk.strategies);
  const clientRecommendations = buildAdaptiveRecommendations('client', disk.strategies);
  const editorRecommendations = buildAdaptiveRecommendations('editor', disk.strategies);

  const clientStrategiesUsed = clientStrategies.filter((s) => s.performance.executions > 0).length;
  const editorStrategiesUsed = editorStrategies.filter((s) => s.performance.executions > 0).length;

  const totalRunsAll = AUTOMATION_MODULES.reduce((sum, k) => sum + controls[k].totalRuns, 0);
  const totalRetriesAll = AUTOMATION_MODULES.reduce((sum, k) => sum + controls[k].totalRetries, 0);
  const totalDurationAll = Object.values(disk.modules).reduce((sum, m) => sum + (m.totalDurationMs || 0), 0);
  const avgExecutionDurationMs = totalRunsAll > 0 ? Math.round(totalDurationAll / totalRunsAll) : 0;

  const activeFollowUps = Object.values(disk.followUps).filter((f) => !f.stoppedReason);

  const totals = {
    leadsDiscovered: controls.leads.leadsDiscovered,
    qualifiedLeadsAdded: controls.leads.qualifiedLeadsAdded,
    outreachSent:
      controls.leads.outreachSent +
      controls.hiring.outreachSent +
      controls.client_communication.outreachSent,
    repliesReceived:
      controls.leads.repliesReceived + controls.client_communication.repliesReceived,
    editorsDiscovered: controls.hiring.editorsDiscovered,
    applicationsReceived: controls.hiring.applicationsReceived,
    failedTasksCount: AUTOMATION_MODULES.reduce((sum, k) => sum + controls[k].failedTasksCount, 0),
    activeModulesCount: AUTOMATION_MODULES.filter((k) => controls[k].status === 'RUNNING').length,
    totalJobsExecuted: totalRunsAll,
    totalRetries: totalRetriesAll,
    avgExecutionDurationMs,
    clientStrategiesUsed,
    clientStrategiesTotal: clientStrategies.length,
    editorStrategiesUsed,
    editorStrategiesTotal: editorStrategies.length,
    clientQueriesExecuted: clientStrategies.reduce((s, x) => s + x.performance.queriesExecuted, 0),
    editorQueriesExecuted: editorStrategies.reduce((s, x) => s + x.performance.queriesExecuted, 0),
    sourcesVerified:
      disk.modules.leads.sourcesVerified + disk.modules.hiring.sourcesVerified,
    pendingFollowUpsCount: activeFollowUps.length,
  };

  const pendingOutboxMutations = options?.drainOutbox ? drainPendingOutboxMutations() : [];

  return {
    controls,
    totals,
    recentRuns: disk.recentRuns.slice(0, 25).map(mapDiskRunToSummary),
    quota,
    emailOutreachPaused: disk.emailOutreachPaused,
    emailOutreachPausedAt: disk.emailOutreachPausedAt,
    gmailTelemetry: { ...disk.gmailTelemetry },
    followUpQueue: activeFollowUps.slice(0, 20),
    strategies: {
      client: clientStrategies,
      editor: editorStrategies,
      clientRecommendations,
      editorRecommendations,
    },
    workerRuntime: {
      backgroundWorkerActive: Boolean(workerHeartbeatTimer),
      workerStartedAt: workerStartedAtIso,
      heartbeatIntervalSeconds: 30,
      statePersistenceMode: 'durable_disk_plus_firestore_sync',
      pendingOutboxCount: disk.pendingOutbox.length,
      cronEndpoint: '/api/automation/cron-tick',
      deploymentNote:
        'Persistent Node.js background worker runs server-side every 30s without needing the browser open and auto-resumes RUNNING modules after restart. Note: AI Studio / Cloud Run preview containers may scale to zero after prolonged idle; configure an external free cron (e.g. Cloud Scheduler) calling POST /api/automation/cron-tick with AUTOMATION_CRON_SECRET for 24/7 uninterrupted execution.',
    },
    integrations: {
      gmailConnected: gmail.status === 'CONNECTED',
      gmailStatus: gmail.status,
      gmailEmail: gmail.connectedEmail || gmail.expectedEmail,
      instagramConnected: instagram.status === 'CONNECTED',
      instagramStatus: instagram.status,
      instagramHandle: instagram.username ? `@${instagram.username}` : instagram.expectedHandle,
    },
    zeroBudgetGuard: {
      paidServicesBlocked: true,
      note: '₹0 free-tier limits strictly enforced (Firecrawl Keyless, Apple iTunes Podcasts + HN Open Index, optional Tavily Free, Gemini Free Tier + 24h cache). Automation pauses automatically if daily quota is reached.',
    },
    pendingOutboxMutations,
  };
}

export async function updateAutomationModuleConfig(params: {
  moduleKey: AutomationModuleKey;
  actorUid: string;
  idToken: string;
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
  }>;
}): Promise<{ control: AutomationControlState; clientMutations: ClientMutation[] }> {
  const ctrl = controlsMap.get(params.moduleKey)!;
  if (typeof params.patch.autoSendGmail === 'boolean') {
    ctrl.autoSendGmail = params.patch.autoSendGmail;
  }
  if (typeof params.patch.allowInstagramReplies === 'boolean') {
    ctrl.allowInstagramReplies = params.patch.allowInstagramReplies;
  }
  if (params.patch.dailyResearchLimit !== undefined) {
    ctrl.dailyResearchLimit = clampNum(params.patch.dailyResearchLimit, 1, 20);
  }
  if (params.patch.dailyOutreachLimit !== undefined) {
    ctrl.dailyOutreachLimit = clampNum(params.patch.dailyOutreachLimit, 1, 50);
  }
  if (params.patch.minQualifyScore !== undefined) {
    ctrl.minQualifyScore = clampNum(params.patch.minQualifyScore, 0, 100);
  }
  if (params.patch.intervalMinutes !== undefined) {
    ctrl.intervalMinutes = clampNum(params.patch.intervalMinutes, 15, 1440);
  }
  if (typeof params.patch.targetIndustry === 'string') {
    ctrl.targetIndustry = sanitizeStr(params.patch.targetIndustry, 120);
  }
  if (typeof params.patch.targetCountry === 'string') {
    ctrl.targetCountry = sanitizeStr(params.patch.targetCountry, 80);
  }
  if (typeof params.patch.requiredSkills === 'string') {
    ctrl.requiredSkills = sanitizeStr(params.patch.requiredSkills, 300);
  }
  ctrl.updatedBy = params.actorUid;

  const clientMutations = await persistControlDoc(ctrl, params.actorUid, params.idToken);
  return { control: { ...ctrl, hasActiveTimer: Boolean(workerHeartbeatTimer) }, clientMutations };
}

async function safeLoadCollection(
  collection: string,
  idToken: string,
  fallback?: Array<Record<string, unknown> & { id: string }>
): Promise<Array<Record<string, unknown> & { id: string }>> {
  if (!idToken || idToken.trim().length < 20) {
    return Array.isArray(fallback) ? fallback : [];
  }
  try {
    return await fsListCollection<Record<string, unknown>>(collection, idToken, 100);
  } catch {
    return Array.isArray(fallback) ? fallback : [];
  }
}

function extractEmail(raw: string): string {
  const match = raw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0].toLowerCase() : '';
}

function extractInstagramUrl(raw: string): string {
  const match = raw.match(/https?:\/\/(?:www\.)?instagram\.com\/[a-zA-Z0-9._-]+/i);
  return match ? match[0] : '';
}

function addDaysIsoDate(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function addDaysIsoTimestamp(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function isSuppressed(
  identifier: string,
  channel: 'email' | 'instagram',
  suppressions: Array<Record<string, unknown>>
): boolean {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return false;
  return suppressions.some((s) => {
    const ch = String(s.channel || '');
    const id = String(s.identifier || '').trim().toLowerCase();
    return id === clean && (ch === 'all' || ch === channel);
  });
}

function isInterestedReply(body: string): boolean {
  return /\b(interested|let'?s talk|call|pricing|rates|quote|sample|sounds good|yes|send details|book a call|portfolio)\b/i.test(
    body
  );
}

// ============================================================================
// MODULE EXECUTION CYCLES (ADAPTIVE 40 CLIENT + 30 EDITOR + INSTANT GMAIL)
// ============================================================================

interface CycleResult {
  summary: string;
  metrics: Record<string, number | string | boolean>;
  mutations: ClientMutation[];
  strategyId: string;
  strategyName: string;
  providerUsed: string;
  queriesExecuted: string[];
  sourcesVerified: number;
  itemsDiscovered: number;
  itemsQualified: number;
  duplicatesSkipped: number;
  outreachSent: number;
  draftsSaved: number;
  repliesSynced: number;
  retries: number;
}

async function runLeadsAutomationCycle(params: {
  ctrl: AutomationControlState;
  actorUid: string;
  actorName: string;
  idToken: string;
  workspace?: AutomationWorkspaceSnapshot;
  forceStrategyId?: string;
}): Promise<CycleResult> {
  const { ctrl, actorUid, actorName, idToken, workspace, forceStrategyId } = params;
  rolloverDailyAutomationCounters();
  const disk = loadAutomationDiskState();

  if (ctrl.dailyResearchUsedToday >= ctrl.dailyResearchLimit) {
    throw new Error(
      `Daily Client Acquisition research limit reached (${ctrl.dailyResearchUsedToday}/${ctrl.dailyResearchLimit}). Raise daily limit or wait for UTC midnight reset.`
    );
  }

  const quota = getResearchQuotaStatusPayload();
  if (quota.researchPaused || quota.dailyConservationLimit.remainingToday <= 0) {
    throw new Error(
      quota.pauseReason ||
        `Free-tier daily research quota exhausted (${quota.dailyConservationLimit.usedToday}/${quota.dailyConservationLimit.maxPerDay}). Paid services are never activated automatically.`
    );
  }

  const [existingLeads, existingProspects, existingOutreach, suppressionList] = await Promise.all([
    safeLoadCollection('leads', idToken, workspace?.leads),
    safeLoadCollection('prospectResearch', idToken, workspace?.prospectResearch),
    safeLoadCollection('outreachMessages', idToken, workspace?.outreachMessages),
    safeLoadCollection('suppressionList', idToken, workspace?.suppressionList),
  ]);

  if (abortFlags.get('leads')) {
    throw new Error('Automation stopped by CEO before research started.');
  }

  // Merge Firestore + durable disk dedupe index so background ticks without live token NEVER duplicate leads
  const existingDomains = new Set<string>(disk.dedupe.leadDomains);
  const existingBrandNames = new Set<string>(disk.dedupe.leadBrands);
  const existingLeadEmails = new Set<string>(disk.dedupe.leadEmails);
  const existingIdempotencyKeys = new Set<string>(disk.dedupe.sentEmailKeys);

  for (const l of existingLeads) {
    const d = normalizeDomain(String(l.website || ''));
    if (d) existingDomains.add(d);
    const b = String(l.brandName || '').trim().toLowerCase();
    if (b) existingBrandNames.add(b);
    const em = String(l.businessEmail || '').trim().toLowerCase();
    if (em) existingLeadEmails.add(em);
  }
  for (const p of existingProspects) {
    const d = normalizeDomain(String(p.website || p.sourceUrl || ''));
    if (d) existingDomains.add(d);
    const b = String(p.businessName || '').trim().toLowerCase();
    if (b) existingBrandNames.add(b);
  }
  for (const m of existingOutreach) {
    const k = String(m.idempotencyKey || '');
    if (k) existingIdempotencyKeys.add(k);
  }

  // Adaptive strategy selection with automatic rotation/retry (up to 2 retries if saturated/error)
  const triedStrategyIds: string[] = [];
  let chosenStrategy: ResearchStrategyDefinition | null = null;
  let researchResult: Awaited<ReturnType<typeof runClientAcquisitionResearch>> | null = null;
  let retries = 0;
  let lastAttemptError = '';

  const topWinningNames = buildStrategySnapshots('client', disk.strategies)
    .filter((s) => s.performance.qualifiedSaved > 0)
    .sort((a, b) => b.qualificationRate - a.qualificationRate)
    .slice(0, 3)
    .map((s) => s.name);

  for (let attempt = 0; attempt < 3; attempt++) {
    if (abortFlags.get('leads')) break;
    const strategy = selectAdaptiveStrategy({
      kind: 'client',
      performanceMap: disk.strategies,
      excludeIds:
        !forceStrategyId && ctrl.lastStrategyId && attempt === 0
          ? [...triedStrategyIds, ctrl.lastStrategyId]
          : triedStrategyIds,
      preferredIndustries: ctrl.targetIndustry ? [ctrl.targetIndustry] : [],
      forceStrategyId: attempt === 0 ? forceStrategyId : undefined,
    });
    triedStrategyIds.push(strategy.id);
    chosenStrategy = strategy;

    const perf = disk.strategies[strategy.id];
    const queries = await buildAdaptiveQueriesForStrategy({
      strategy,
      perf,
      targetCountry: ctrl.targetCountry,
      targetIndustry: ctrl.targetIndustry,
      topWinningStrategyNames: topWinningNames,
    });

    try {
      const res = await runClientAcquisitionResearch({
        actorUid,
        actorName,
        actorRole: 'ceo',
        idToken,
        input: {
          industry: strategy.industryTags[0] || ctrl.targetIndustry || 'Creators & Businesses',
          country: ctrl.targetCountry || 'Global',
          quantity: 5,
          preferredProvider: strategy.preferredProviderHint,
          jobTitle: `Auto Leads #${strategy.number} · ${strategy.name}`,
          existingDomains: Array.from(existingDomains),
          existingBrandNames: Array.from(existingBrandNames),
          customQueries: queries,
          strategyId: strategy.id,
          strategyName: strategy.name,
          recommendedServiceHint: strategy.recommendedService,
          emailAngleHint: strategy.emailAngle,
        },
      });

      const verifiedEmailCount = res.prospects.filter(
        (p) => p.contactVerificationStatus === 'verified_public'
      ).length;

      recordStrategyExecutionOutcome({
        strategyId: strategy.id,
        queriesExecuted: res.queriesExecuted.length,
        sourcesFound: res.sourcesCollectedCount,
        verifiedCount: verifiedEmailCount,
        qualifiedSaved: res.prospectsFoundCount,
        duplicatesSkipped: res.duplicatesSkippedCount,
        failed: false,
        lastQueryUsed: res.queriesExecuted[0] || queries[0],
      });

      researchResult = res;
      if (res.prospectsFoundCount > 0) {
        break;
      }
      // If 0 fresh prospects (all duplicates), rotate cleanly to next strategy!
      retries += 1;
    } catch (err) {
      lastAttemptError = err instanceof Error ? err.message : 'Research strategy attempt failed.';
      recordStrategyExecutionOutcome({
        strategyId: strategy.id,
        queriesExecuted: queries.length,
        sourcesFound: 0,
        verifiedCount: 0,
        qualifiedSaved: 0,
        duplicatesSkipped: 0,
        failed: true,
        lastQueryUsed: queries[0],
        lastError: lastAttemptError,
      });
      retries += 1;
      // Stop retrying immediately if global quota/pause triggered
      if (
        lastAttemptError.includes('PAUSED') ||
        lastAttemptError.includes('conservation cap') ||
        lastAttemptError.includes('rate limit')
      ) {
        break;
      }
    }
  }

  if (!researchResult || !chosenStrategy) {
    throw new Error(
      lastAttemptError ||
        'All attempted client discovery strategies failed or were rate-limited. Automation will retry cleanly on next window.'
    );
  }

  ctrl.dailyResearchUsedToday += 1;
  ctrl.leadsDiscovered += researchResult.prospectsFoundCount;
  ctrl.lastStrategyId = chosenStrategy.id;
  ctrl.lastStrategyName = `#${chosenStrategy.number} ${chosenStrategy.name}`;
  disk.modules.leads.sourcesVerified += researchResult.sourcesCollectedCount;
  disk.modules.leads.queriesExecuted += researchResult.queriesExecuted.length;

  const mutations: ClientMutation[] = [...researchResult.clientMutations];
  const nowIso = new Date().toISOString();
  const gmailSummary = getGmailStatusSummary();
  const gmailLive = gmailSummary.status === 'CONNECTED';
  const igSummary = getInstagramStatusSummary();
  const igLive = igSummary.status === 'CONNECTED';
  const agencyEmail = getPrimaryAgencyEmail();

  let qualifiedAddedCount = 0;
  let emailsSentCount = 0;
  let draftsSavedCount = 0;
  let repliesSyncedCount = 0;
  let followUpsSentCount = 0;

  const newlySavedDomains: string[] = [];
  const newlySavedBrands: string[] = [];
  const newlySavedEmails: string[] = [];
  const newlySentKeys: string[] = [];

  // 2. Qualify prospects, save to CRM (even when Gmail/IG disconnected), & execute Instant Automatic Gmail Outreach when permitted
  for (const prospect of researchResult.prospects) {
    if (abortFlags.get('leads')) break;

    const score = Number(prospect.score || 0);
    if (score < ctrl.minQualifyScore) continue;

    const brandName = sanitizeStr(prospect.businessName || 'Verified Prospect', 140);
    const website = sanitizeStr(prospect.website || prospect.sourceUrl || '', 300);
    const domain = normalizeDomain(website);
    const email = extractEmail(String(prospect.publicContactEmail || ''));
    const isVerifiedPublicEmail =
      Boolean(email) && String(prospect.contactVerificationStatus || '') === 'verified_public';
    const instagramUrl = extractInstagramUrl(String(prospect.publicSocialLinks || ''));

    if (
      existingBrandNames.has(brandName.toLowerCase()) ||
      (domain && existingDomains.has(domain)) ||
      (email && existingLeadEmails.has(email))
    ) {
      continue;
    }

    if (isVerifiedPublicEmail) {
      disk.gmailTelemetry.verifiedBusinessEmailsFound += 1;
    }

    const leadId = makeSafeDocId('lead');
    const draftSubject = sanitizeStr(
      prospect.draftEmailSubject ||
        `${chosenStrategy.recommendedService.split('&')[0].trim()} idea for ${brandName}`,
      200
    );
    const draftBody = sanitizeStr(
      prospect.draftEmailBody ||
        `Hi ${brandName} team,\n\nI came across ${brandName} (${website}) and wanted to reach out from Motionexa — we specialize in ${chosenStrategy.recommendedService.toLowerCase()}.\n\n${chosenStrategy.emailAngle}\n\nWould you be open to seeing a quick tailored concept for ${brandName}?\n\nBest regards,\nMotionexa Agency\n${agencyEmail}\n\n(Reply "unsubscribe" anytime to opt out of future emails.)`,
      3000
    );
    const draftIg = sanitizeStr(
      prospect.draftInstagramDm ||
        `Hey ${brandName} team! Saw your work at ${website} — we help ${chosenStrategy.industryTags[0] || 'growing'} brands scale with ${chosenStrategy.recommendedService.toLowerCase()} at Motionexa. Open to a quick idea?`,
      1500
    );

    const emailDedupeKey = `auto_lead_${leadId}_email`;
    const emailSuppressed = email ? isSuppressed(email, 'email', suppressionList) : false;

    let emailActuallySent = false;
    let emailFailed = false;
    let sentProviderMsgId = '';
    let sentThreadId = '';
    let sentAtIso = '';
    let emailStatusNote = '';

    // INSTANT AUTOMATIC GMAIL OUTREACH (strictly gated on verified public email + connected Gmail + not paused + not suppressed + daily limit)
    const canInstantSendGmail =
      isVerifiedPublicEmail &&
      !emailSuppressed &&
      ctrl.autoSendGmail &&
      !disk.emailOutreachPaused &&
      gmailLive &&
      ctrl.dailyOutreachUsedToday < ctrl.dailyOutreachLimit &&
      !existingIdempotencyKeys.has(emailDedupeKey) &&
      !sentDedupeKeysToday.has(emailDedupeKey) &&
      !abortFlags.get('leads');

    if (canInstantSendGmail) {
      try {
        const sendRes = await sendApprovedGmailEmail({
          to: email,
          subject: draftSubject,
          textBody: draftBody,
          idempotencyKey: emailDedupeKey,
          suppressed: emailSuppressed,
        });
        if (sendRes.dispatched && sendRes.providerMessageId) {
          emailActuallySent = true;
          sentProviderMsgId = sendRes.providerMessageId;
          sentThreadId = sendRes.threadId || '';
          sentAtIso = sendRes.sentAt || nowIso;
          emailsSentCount += 1;
          ctrl.outreachSent += 1;
          ctrl.dailyOutreachUsedToday += 1;
          sentDedupeKeysToday.add(emailDedupeKey);
          newlySentKeys.push(emailDedupeKey);

          disk.gmailTelemetry.emailsSentCount += 1;
          disk.gmailTelemetry.lastSentAt = sentAtIso;
          disk.strategies[chosenStrategy.id].emailsSent += 1;

          // Register 2-step polite automatic follow-up (+3 days)
          disk.followUps[leadId] = {
            leadId,
            brandName,
            recipientEmail: email,
            industry: sanitizeStr(prospect.industry || chosenStrategy.industryTags[0] || 'Business', 100),
            recommendedService: chosenStrategy.recommendedService,
            subject: draftSubject,
            threadId: sentThreadId,
            lastProviderMessageId: sentProviderMsgId,
            firstSentAt: sentAtIso,
            lastSentAt: sentAtIso,
            followUpCount: 0,
            nextFollowUpAt: addDaysIsoTimestamp(3),
            stoppedReason: '',
          };
          disk.modules.leads.followUpsScheduled += 1;
        } else {
          emailFailed = true;
          emailStatusNote = sanitizeStr(sendRes.message || 'Gmail send did not complete.', 500);
          disk.gmailTelemetry.emailsFailedCount += 1;
          disk.gmailTelemetry.gmailErrorsCount += 1;
          disk.gmailTelemetry.lastGmailError = emailStatusNote;
        }
      } catch (err) {
        emailFailed = true;
        emailStatusNote = sanitizeStr(
          err instanceof Error ? err.message : 'Gmail API send error.',
          500
        );
        disk.gmailTelemetry.emailsFailedCount += 1;
        disk.gmailTelemetry.gmailErrorsCount += 1;
        disk.gmailTelemetry.lastGmailError = emailStatusNote;
      }
    } else if (email && !emailSuppressed) {
      if (!gmailLive) {
        emailStatusNote = `Saved as DRAFT: Gmail (${agencyEmail}) is ${gmailSummary.status.replace('_', ' ')}. Connect Gmail to enable instant automatic sending.`;
      } else if (disk.emailOutreachPaused) {
        emailStatusNote = 'Saved as DRAFT: Instant Automatic Email Sending is currently PAUSED by CEO.';
      } else if (!ctrl.autoSendGmail) {
        emailStatusNote = 'Saved as DRAFT: Automatic Gmail sending is disabled in Leads settings.';
      } else if (!isVerifiedPublicEmail) {
        emailStatusNote = 'Saved as DRAFT: Contact email was not directly verified on official website/RSS.';
      } else {
        emailStatusNote = `Saved as DRAFT: Daily automatic email limit reached (${ctrl.dailyOutreachUsedToday}/${ctrl.dailyOutreachLimit}).`;
      }
    }

    // Create qualified Lead in CRM (ALWAYS saved even when Gmail/IG are disconnected!)
    mutations.push({
      op: 'set',
      collection: 'leads',
      docId: leadId,
      data: {
        brandName,
        website,
        instagramUrl,
        businessEmail: email,
        industry: sanitizeStr(
          prospect.industry || chosenStrategy.industryTags[0] || ctrl.targetIndustry || 'Creator Brand',
          100
        ),
        contactName: sanitizeStr(brandName, 120),
        leadScore: clampNum(score, 0, 100),
        researchNotes: sanitizeStr(
          `[AUTO #${chosenStrategy.number} · ${score}/100] ${prospect.suitabilityReason || ''} Service: ${chosenStrategy.recommendedService}. Source: ${prospect.sourceUrl || website}`,
          2000
        ),
        outreachStatus: emailActuallySent ? 'CONTACTED' : 'MESSAGE READY',
        outreachChannel:
          email && instagramUrl ? 'both' : email ? 'email' : instagramUrl ? 'instagram' : 'none',
        draftEmailSubject: draftSubject,
        draftEmailBody: draftBody,
        draftInstagramDm: draftIg,
        unsubscribed: emailSuppressed,
        lastContactDate: emailActuallySent ? nowIso.slice(0, 10) : '',
        nextFollowUpDate: addDaysIsoDate(3),
        createdBy: actorUid,
      },
      serverTimeFields: ['createdAt', 'updatedAt'],
    });

    existingBrandNames.add(brandName.toLowerCase());
    newlySavedBrands.push(brandName.toLowerCase());
    if (domain) {
      existingDomains.add(domain);
      newlySavedDomains.push(domain);
    }
    if (email) {
      existingLeadEmails.add(email);
      newlySavedEmails.push(email);
    }
    qualifiedAddedCount += 1;
    ctrl.qualifiedLeadsAdded += 1;

    if (prospect.id) {
      mutations.push({
        op: 'update',
        collection: 'prospectResearch',
        docId: String(prospect.id),
        data: {
          researchStatus: 'promoted_to_crm',
          promotedLeadId: leadId,
        },
        serverTimeFields: ['updatedAt'],
      });
    }

    // Save Email outreach record — NEVER mark draft as sent!
    if (email && !emailSuppressed) {
      const msgStatus = emailActuallySent ? 'sent' : emailFailed ? 'failed' : 'draft';
      mutations.push({
        op: 'set',
        collection: 'outreachMessages',
        docId: makeSafeDocId('omsg'),
        data: {
          channel: 'email',
          direction: 'outbound',
          status: msgStatus,
          threadId: sentThreadId || `auto_thread_${leadId}`,
          providerMessageId: sentProviderMsgId,
          fromAddress: agencyEmail,
          toAddress: email,
          recipientName: brandName,
          subject: draftSubject,
          body: draftBody,
          linkedEntityType: 'lead',
          linkedEntityId: leadId,
          linkedEntityLabel: brandName,
          approvalStatus: emailActuallySent ? 'approved' : 'pending',
          approvedByUid: emailActuallySent ? actorUid : 'pending',
          idempotencyKey: emailDedupeKey,
          aiGenerated: true,
          followUpDueDate: addDaysIsoDate(3),
          windowExpiresAt: '',
          errorMessage: emailStatusNote,
          sentOrReceivedAt: sentAtIso || nowIso,
          createdBy: actorUid,
        },
        serverTimeFields: ['createdAt', 'updatedAt'],
      });
      if (!emailActuallySent && !emailFailed) {
        draftsSavedCount += 1;
        disk.modules.leads.draftsSaved += 1;
        disk.gmailTelemetry.emailsSavedAsDraftsCount += 1;
      }
    }

    // Save Instagram outreach as DRAFT (strictly compliant — Meta official API does not allow unsolicited cold DMs)
    if (instagramUrl) {
      const igHandle = instagramUrl
        .replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '')
        .replace(/\/.*$/, '');
      const igDedupeKey = `auto_lead_${leadId}_ig`;
      if (igHandle && !isSuppressed(`@${igHandle}`, 'instagram', suppressionList)) {
        mutations.push({
          op: 'set',
          collection: 'outreachMessages',
          docId: makeSafeDocId('omsg'),
          data: {
            channel: 'instagram',
            direction: 'outbound',
            status: 'draft',
            threadId: `ig_draft_${leadId}`,
            providerMessageId: '',
            fromAddress: igSummary.expectedHandle || '@motionexa.media',
            toAddress: `@${igHandle}`,
            recipientName: brandName,
            subject: `Instagram Outreach · ${brandName}`,
            body: draftIg,
            linkedEntityType: 'lead',
            linkedEntityId: leadId,
            linkedEntityLabel: brandName,
            approvalStatus: 'pending',
            approvedByUid: 'pending',
            idempotencyKey: igDedupeKey,
            aiGenerated: true,
            followUpDueDate: addDaysIsoDate(3),
            windowExpiresAt: '',
            errorMessage: igLive
              ? 'Saved as DRAFT: Meta Messaging API permits replies inside an active 24-hour customer thread only.'
              : 'Saved as DRAFT: Official Meta Instagram API is not connected yet.',
            sentOrReceivedAt: nowIso,
            createdBy: actorUid,
          },
          serverTimeFields: ['createdAt', 'updatedAt'],
        });
        draftsSavedCount += 1;
      }
    }
  }

  // 3. Sync live Gmail replies & unsubscribes AND process due polite 2-step follow-ups
  if (gmailLive && !abortFlags.get('leads')) {
    try {
      const syncRes = await syncRecentGmailMessages(20);
      if (syncRes.ok) {
        const knownProviderIds = new Set(
          existingOutreach.map((m) => String(m.providerMessageId || '')).filter(Boolean)
        );
        const leadByEmail = new Map<string, Record<string, unknown> & { id: string }>();
        for (const l of existingLeads) {
          const em = String(l.businessEmail || '').trim().toLowerCase();
          if (em) leadByEmail.set(em, l);
        }

        for (const msg of syncRes.messages) {
          if (msg.direction !== 'inbound') continue;
          const sender = msg.fromAddress.toLowerCase();

          // Immediately stop any active follow-up sequence for anyone who replied or unsubscribed!
          for (const fu of Object.values(disk.followUps)) {
            if (fu.recipientEmail.toLowerCase() === sender && !fu.stoppedReason) {
              fu.stoppedReason = msg.detectedUnsubscribe ? 'unsubscribed' : 'replied';
              fu.nextFollowUpAt = '';
            }
          }

          if (knownProviderIds.has(msg.providerMessageId)) continue;
          const matchedLead = leadByEmail.get(sender);

          if (msg.detectedUnsubscribe && !isSuppressed(sender, 'email', suppressionList)) {
            disk.gmailTelemetry.unsubscribesDetectedCount += 1;
            mutations.push({
              op: 'set',
              collection: 'suppressionList',
              docId: makeSafeDocId('sup'),
              data: {
                channel: 'email',
                identifier: sanitizeStr(sender, 200),
                reason: 'unsubscribe_reply',
                notes: sanitizeStr(`Auto-suppressed from Gmail reply: ${msg.subject}`, 400),
                addedByUid: actorUid,
              },
              serverTimeFields: ['createdAt'],
            });
          }

          if (matchedLead) {
            repliesSyncedCount += 1;
            ctrl.repliesReceived += 1;
            disk.gmailTelemetry.repliesReceivedCount += 1;
            const interested = !msg.detectedUnsubscribe && isInterestedReply(msg.body);
            if (interested) {
              disk.gmailTelemetry.interestedResponsesCount += 1;
            }
            mutations.push({
              op: 'set',
              collection: 'outreachMessages',
              docId: makeSafeDocId('omsg'),
              data: {
                channel: 'email',
                direction: 'inbound',
                status: 'replied',
                threadId: sanitizeStr(msg.threadId, 160),
                providerMessageId: sanitizeStr(msg.providerMessageId, 200),
                fromAddress: sanitizeStr(sender, 200),
                toAddress: agencyEmail,
                recipientName: sanitizeStr(String(matchedLead.brandName || msg.fromName), 140),
                subject: sanitizeStr(msg.subject, 240),
                body: sanitizeStr(msg.body, 4000),
                linkedEntityType: 'lead',
                linkedEntityId: matchedLead.id,
                linkedEntityLabel: sanitizeStr(String(matchedLead.brandName || sender), 160),
                approvalStatus: 'not_required',
                approvedByUid: actorUid,
                idempotencyKey: `gmail_in_${msg.providerMessageId}`,
                aiGenerated: false,
                followUpDueDate: '',
                windowExpiresAt: '',
                errorMessage: '',
                sentOrReceivedAt: msg.sentOrReceivedAt,
                createdBy: actorUid,
              },
              serverTimeFields: ['createdAt', 'updatedAt'],
            });
            mutations.push({
              op: 'update',
              collection: 'leads',
              docId: matchedLead.id,
              data: {
                outreachStatus: msg.detectedUnsubscribe
                  ? 'NOT INTERESTED'
                  : interested
                  ? 'INTERESTED'
                  : 'REPLIED',
                unsubscribed: Boolean(msg.detectedUnsubscribe),
                lastContactDate: msg.sentOrReceivedAt.slice(0, 10),
              },
              serverTimeFields: ['updatedAt'],
            });
          }
        }
      }
    } catch {
      // Non-fatal: preserve discovered leads & drafts
    }

    // Process due polite follow-ups (max 2 follow-ups per lead)
    if (ctrl.autoSendGmail && !disk.emailOutreachPaused && !abortFlags.get('leads')) {
      const nowMs = Date.now();
      for (const fu of Object.values(disk.followUps)) {
        if (fu.stoppedReason || fu.followUpCount >= 2) continue;
        if (!fu.nextFollowUpAt || Date.parse(fu.nextFollowUpAt) > nowMs) continue;
        if (ctrl.dailyOutreachUsedToday >= ctrl.dailyOutreachLimit) break;
        if (isSuppressed(fu.recipientEmail, 'email', suppressionList)) {
          fu.stoppedReason = 'unsubscribed';
          fu.nextFollowUpAt = '';
          continue;
        }

        const nextNum = fu.followUpCount + 1;
        const fuDedupeKey = `auto_fu${nextNum}_${fu.leadId}`;
        if (existingIdempotencyKeys.has(fuDedupeKey) || sentDedupeKeysToday.has(fuDedupeKey)) {
          continue;
        }

        const fuSubject = fu.subject.toLowerCase().startsWith('re:')
          ? fu.subject
          : `Re: ${fu.subject}`;
        const fuBody =
          nextNum === 1
            ? `Hi ${fu.brandName} team,\n\nQuick friendly follow-up on my note below regarding ${fu.recommendedService.toLowerCase()} for ${fu.brandName}. Happy to put together a short sample edit or creative audit if helpful.\n\nBest,\nMotionexa Agency\n${agencyEmail}\n\n(Reply "unsubscribe" if you'd prefer not to hear from us.)`
            : `Hi ${fu.brandName} team,\n\nLast quick note from Motionexa — I don't want to clutter your inbox. If video editing or short-form content support becomes a priority later this quarter, feel free to reply anytime.\n\nWishing you a strong quarter ahead,\nMotionexa Agency\n${agencyEmail}\n\n(Reply "unsubscribe" to opt out.)`;

        try {
          const fuRes = await sendApprovedGmailEmail({
            to: fu.recipientEmail,
            subject: fuSubject,
            textBody: fuBody,
            threadId: fu.threadId || undefined,
            inReplyToMessageId: fu.lastProviderMessageId || undefined,
            idempotencyKey: fuDedupeKey,
            suppressed: false,
          });
          if (fuRes.dispatched && fuRes.providerMessageId) {
            followUpsSentCount += 1;
            emailsSentCount += 1;
            ctrl.outreachSent += 1;
            ctrl.dailyOutreachUsedToday += 1;
            sentDedupeKeysToday.add(fuDedupeKey);
            newlySentKeys.push(fuDedupeKey);

            fu.followUpCount = nextNum;
            fu.lastSentAt = fuRes.sentAt || nowIso;
            fu.lastProviderMessageId = fuRes.providerMessageId;
            if (nextNum >= 2) {
              fu.stoppedReason = 'max_followups_reached';
              fu.nextFollowUpAt = '';
            } else {
              fu.nextFollowUpAt = addDaysIsoTimestamp(4);
            }

            disk.gmailTelemetry.followUpsSentCount += 1;
            disk.gmailTelemetry.emailsSentCount += 1;
            disk.gmailTelemetry.lastSentAt = fu.lastSentAt;

            mutations.push({
              op: 'set',
              collection: 'outreachMessages',
              docId: makeSafeDocId('omsg'),
              data: {
                channel: 'email',
                direction: 'outbound',
                status: 'sent',
                threadId: fuRes.threadId || fu.threadId || `auto_thread_${fu.leadId}`,
                providerMessageId: fuRes.providerMessageId,
                fromAddress: agencyEmail,
                toAddress: fu.recipientEmail,
                recipientName: fu.brandName,
                subject: fuSubject,
                body: fuBody,
                linkedEntityType: 'lead',
                linkedEntityId: fu.leadId,
                linkedEntityLabel: fu.brandName,
                approvalStatus: 'approved',
                approvedByUid: actorUid,
                idempotencyKey: fuDedupeKey,
                aiGenerated: true,
                followUpDueDate: nextNum >= 2 ? '' : addDaysIsoDate(4),
                windowExpiresAt: '',
                errorMessage: '',
                sentOrReceivedAt: fu.lastSentAt,
                createdBy: actorUid,
              },
              serverTimeFields: ['createdAt', 'updatedAt'],
            });
          }
        } catch (err) {
          disk.gmailTelemetry.gmailErrorsCount += 1;
          disk.gmailTelemetry.lastGmailError = sanitizeStr(
            err instanceof Error ? err.message : 'Follow-up send failed.',
            240
          );
        }
      }
    }
  }

  addToDedupeIndex({
    leadDomains: newlySavedDomains,
    leadBrands: newlySavedBrands,
    leadEmails: newlySavedEmails,
    sentEmailKeys: newlySentKeys,
  });
  saveAutomationDiskState(disk);

  const summary = `Strategy #${chosenStrategy.number} (${chosenStrategy.name}) via ${researchResult.providerUsed}: discovered ${researchResult.prospectsFoundCount} prospects, saved ${qualifiedAddedCount} CRM leads (≥${ctrl.minQualifyScore}), sent ${emailsSentCount} live Gmail emails (${followUpsSentCount} follow-ups), saved ${draftsSavedCount} drafts, tracked ${repliesSyncedCount} replies.`;

  return {
    summary,
    metrics: {
      strategyId: chosenStrategy.id,
      strategyName: chosenStrategy.name,
      prospectsFound: researchResult.prospectsFoundCount,
      qualifiedLeadsAdded: qualifiedAddedCount,
      emailsSent: emailsSentCount,
      followUpsSent: followUpsSentCount,
      draftsSaved: draftsSavedCount,
      repliesSynced: repliesSyncedCount,
      duplicatesSkipped: researchResult.duplicatesSkippedCount,
      provider: researchResult.providerUsed,
      gmailAutoSendActive: ctrl.autoSendGmail && !disk.emailOutreachPaused && gmailLive,
    },
    mutations,
    strategyId: chosenStrategy.id,
    strategyName: chosenStrategy.name,
    providerUsed: researchResult.providerUsed,
    queriesExecuted: researchResult.queriesExecuted,
    sourcesVerified: researchResult.sourcesCollectedCount,
    itemsDiscovered: researchResult.prospectsFoundCount,
    itemsQualified: qualifiedAddedCount,
    duplicatesSkipped: researchResult.duplicatesSkippedCount,
    outreachSent: emailsSentCount,
    draftsSaved: draftsSavedCount,
    repliesSynced: repliesSyncedCount,
    retries,
  };
}

const APPLICATION_EVAL_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    evaluations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          applicationId: { type: Type.STRING },
          fitScore: { type: Type.INTEGER },
          recommendedStage: { type: Type.STRING },
          testBriefOrFeedback: { type: Type.STRING },
          inviteEmailSubject: { type: Type.STRING },
          inviteEmailBody: { type: Type.STRING },
        },
        required: [
          'applicationId',
          'fitScore',
          'recommendedStage',
          'testBriefOrFeedback',
          'inviteEmailSubject',
          'inviteEmailBody',
        ],
      },
    },
  },
  required: ['evaluations'],
};

async function runHiringAutomationCycle(params: {
  ctrl: AutomationControlState;
  actorUid: string;
  actorName: string;
  idToken: string;
  workspace?: AutomationWorkspaceSnapshot;
  forceStrategyId?: string;
}): Promise<CycleResult> {
  const { ctrl, actorUid, actorName, idToken, workspace, forceStrategyId } = params;
  rolloverDailyAutomationCounters();
  const disk = loadAutomationDiskState();

  if (ctrl.dailyResearchUsedToday >= ctrl.dailyResearchLimit) {
    throw new Error(
      `Daily Editor Recruitment research limit reached (${ctrl.dailyResearchUsedToday}/${ctrl.dailyResearchLimit}).`
    );
  }

  const quota = getResearchQuotaStatusPayload();
  if (quota.researchPaused || quota.dailyConservationLimit.remainingToday <= 0) {
    throw new Error(
      quota.pauseReason ||
        `Free-tier daily research quota exhausted (${quota.dailyConservationLimit.usedToday}/${quota.dailyConservationLimit.maxPerDay}).`
    );
  }

  const [existingCandidates, existingApplications, existingOutreach, suppressionList] =
    await Promise.all([
      safeLoadCollection('editorCandidates', idToken, workspace?.editorCandidates),
      safeLoadCollection('editorApplications', idToken, workspace?.editorApplications),
      safeLoadCollection('outreachMessages', idToken, workspace?.outreachMessages),
      safeLoadCollection('suppressionList', idToken, workspace?.suppressionList),
    ]);

  if (abortFlags.get('hiring')) {
    throw new Error('Hiring automation stopped by CEO before portfolio search started.');
  }

  const existingPortfolioKeys = new Set<string>(disk.dedupe.editorPortfolioKeys);
  const existingNames = new Set<string>(disk.dedupe.editorNames);
  const existingIdempotencyKeys = new Set<string>(disk.dedupe.sentEmailKeys);

  for (const c of existingCandidates) {
    const pk = normalizePortfolioKey(String(c.normalizedPortfolioKey || c.portfolioUrl || ''));
    if (pk) existingPortfolioKeys.add(pk);
    const nm = String(c.fullName || '').trim().toLowerCase();
    if (nm) existingNames.add(nm);
  }
  for (const m of existingOutreach) {
    const k = String(m.idempotencyKey || '');
    if (k) existingIdempotencyKeys.add(k);
  }

  // Adaptive 30-strategy selection with automatic rotation/retry
  const triedStrategyIds: string[] = [];
  let chosenStrategy: ResearchStrategyDefinition | null = null;
  let researchResult: Awaited<ReturnType<typeof runEditorRecruitmentResearch>> | null = null;
  let retries = 0;
  let lastAttemptError = '';

  for (let attempt = 0; attempt < 3; attempt++) {
    if (abortFlags.get('hiring')) break;
    const strategy = selectAdaptiveStrategy({
      kind: 'editor',
      performanceMap: disk.strategies,
      excludeIds:
        !forceStrategyId && ctrl.lastStrategyId && attempt === 0
          ? [...triedStrategyIds, ctrl.lastStrategyId]
          : triedStrategyIds,
      forceStrategyId: attempt === 0 ? forceStrategyId : undefined,
    });
    triedStrategyIds.push(strategy.id);
    chosenStrategy = strategy;

    const perf = disk.strategies[strategy.id];
    const queries = await buildAdaptiveQueriesForStrategy({
      strategy,
      perf,
      targetCountry: ctrl.targetCountry,
    });

    try {
      const res = await runEditorRecruitmentResearch({
        actorUid,
        actorName,
        actorRole: 'ceo',
        idToken,
        input: {
          requiredSkills:
            ctrl.requiredSkills ||
            'Short-form video editing, Premiere Pro, After Effects, Motion Graphics',
          budgetRange: 'Flexible / per project',
          experienceLevel: 'Mid to Senior',
          availabilityRequirement: '15-30 hrs/week',
          country: ctrl.targetCountry || 'Global / Remote',
          quantity: 5,
          preferredProvider: strategy.preferredProviderHint,
          jobTitle: `Auto Hiring #${strategy.number} · ${strategy.name}`,
          existingPortfolioKeys: Array.from(existingPortfolioKeys),
          existingNames: Array.from(existingNames),
          customQueries: queries,
          strategyId: strategy.id,
          strategyName: strategy.name,
          emailAngleHint: strategy.emailAngle,
        },
      });

      const verifiedContactsCount = res.candidates.filter(
        (c) => c.contactVerificationStatus === 'verified_public'
      ).length;

      recordStrategyExecutionOutcome({
        strategyId: strategy.id,
        queriesExecuted: res.queriesExecuted.length,
        sourcesFound: res.sourcesCollectedCount,
        verifiedCount: verifiedContactsCount + res.candidatesFoundCount,
        qualifiedSaved: res.candidatesFoundCount,
        duplicatesSkipped: res.duplicatesSkippedCount,
        failed: false,
        lastQueryUsed: res.queriesExecuted[0] || queries[0],
      });

      researchResult = res;
      if (res.candidatesFoundCount > 0) {
        break;
      }
      retries += 1;
    } catch (err) {
      lastAttemptError = err instanceof Error ? err.message : 'Editor strategy attempt failed.';
      recordStrategyExecutionOutcome({
        strategyId: strategy.id,
        queriesExecuted: queries.length,
        sourcesFound: 0,
        verifiedCount: 0,
        qualifiedSaved: 0,
        duplicatesSkipped: 0,
        failed: true,
        lastQueryUsed: queries[0],
        lastError: lastAttemptError,
      });
      retries += 1;
      if (
        lastAttemptError.includes('PAUSED') ||
        lastAttemptError.includes('conservation cap') ||
        lastAttemptError.includes('rate limit')
      ) {
        break;
      }
    }
  }

  if (!researchResult || !chosenStrategy) {
    throw new Error(
      lastAttemptError ||
        'All attempted editor recruitment strategies failed or were rate-limited.'
    );
  }

  ctrl.dailyResearchUsedToday += 1;
  ctrl.editorsDiscovered += researchResult.candidatesFoundCount;
  ctrl.applicationsReceived = Math.max(ctrl.applicationsReceived, existingApplications.length);
  ctrl.lastStrategyId = chosenStrategy.id;
  ctrl.lastStrategyName = `#${chosenStrategy.number} ${chosenStrategy.name}`;
  disk.modules.hiring.sourcesVerified += researchResult.sourcesCollectedCount;
  disk.modules.hiring.queriesExecuted += researchResult.queriesExecuted.length;

  const mutations: ClientMutation[] = [...researchResult.clientMutations];
  const nowIso = new Date().toISOString();
  const gmailLive = getGmailStatusSummary().status === 'CONNECTED';
  const agencyEmail = getPrimaryAgencyEmail();

  let shortlistedCount = 0;
  let invitesSentCount = 0;
  let draftsSavedCount = 0;
  let appsAdvancedCount = 0;

  const newPortfolioKeys: string[] = [];
  const newNames: string[] = [];
  const newSentKeys: string[] = [];

  for (const candidate of researchResult.candidates) {
    if (abortFlags.get('hiring')) break;
    const pk = normalizePortfolioKey(String(candidate.normalizedPortfolioKey || candidate.portfolioUrl || ''));
    const fullName = sanitizeStr(candidate.fullName || 'Editor Candidate', 140);
    if (pk) newPortfolioKeys.push(pk);
    if (fullName) newNames.push(fullName.toLowerCase());

    const score = Number(candidate.score || 0);
    if (score < ctrl.minQualifyScore) continue;

    shortlistedCount += 1;
    const email = extractEmail(String(candidate.publicContact || ''));
    const isVerifiedEmail =
      Boolean(email) && String(candidate.contactVerificationStatus || '') === 'verified_public';
    const inviteSubject = `Freelance Video Editor / Motion Opportunity — Motionexa Agency`;
    const inviteBody = sanitizeStr(
      candidate.recruitmentInviteDraft ||
        `Hi ${fullName},\n\nWe reviewed your public portfolio (${candidate.portfolioUrl}) and were impressed by your work. Motionexa Agency is expanding our vetted freelance editing & motion graphics roster.\n\nAre you currently available for remote freelance projects? If so, please reply with your availability and per-project rates or apply via our Motionexa Careers portal so we can share a paid test-edit brief.\n\nBest regards,\nMotionexa Recruitment\n${agencyEmail}\n\n(Reply "unsubscribe" if you'd prefer not to receive freelance invitations.)`,
      3000
    );

    const dedupeKey = `auto_hire_${candidate.id}_invite`;
    const suppressed = email ? isSuppressed(email, 'email', suppressionList) : false;
    let sent = false;
    let failed = false;
    let providerMessageId = '';
    let threadId = '';
    let note = '';

    if (
      isVerifiedEmail &&
      !suppressed &&
      ctrl.autoSendGmail &&
      !disk.emailOutreachPaused &&
      gmailLive &&
      ctrl.dailyOutreachUsedToday < ctrl.dailyOutreachLimit &&
      !existingIdempotencyKeys.has(dedupeKey) &&
      !sentDedupeKeysToday.has(dedupeKey) &&
      !abortFlags.get('hiring')
    ) {
      try {
        const res = await sendApprovedGmailEmail({
          to: email,
          subject: inviteSubject,
          textBody: inviteBody,
          idempotencyKey: dedupeKey,
          suppressed,
        });
        if (res.dispatched && res.providerMessageId) {
          sent = true;
          providerMessageId = res.providerMessageId;
          threadId = res.threadId || '';
          invitesSentCount += 1;
          ctrl.outreachSent += 1;
          ctrl.dailyOutreachUsedToday += 1;
          sentDedupeKeysToday.add(dedupeKey);
          newSentKeys.push(dedupeKey);
          disk.gmailTelemetry.emailsSentCount += 1;
          disk.strategies[chosenStrategy.id].emailsSent += 1;
        } else {
          failed = true;
          note = sanitizeStr(res.message || 'Gmail invite send skipped.', 500);
        }
      } catch (err) {
        failed = true;
        note = sanitizeStr(err instanceof Error ? err.message : 'Invite email failed', 500);
      }
    } else if (email && !suppressed) {
      note = !gmailLive
        ? `Saved as DRAFT: Gmail (${agencyEmail}) is not connected yet.`
        : disk.emailOutreachPaused
        ? 'Saved as DRAFT: Instant Automatic Email Sending is paused.'
        : 'Saved as DRAFT: Pending review/verification before sending.';
    }

    if (candidate.id) {
      mutations.push({
        op: 'update',
        collection: 'editorCandidates',
        docId: String(candidate.id),
        data: {
          researchStatus: sent ? 'invited' : 'shortlisted',
        },
        serverTimeFields: ['updatedAt'],
      });
    }

    if (email && !suppressed) {
      mutations.push({
        op: 'set',
        collection: 'outreachMessages',
        docId: makeSafeDocId('omsg'),
        data: {
          channel: 'email',
          direction: 'outbound',
          status: sent ? 'sent' : failed ? 'failed' : 'draft',
          threadId: threadId || `auto_hire_${candidate.id}`,
          providerMessageId,
          fromAddress: agencyEmail,
          toAddress: email,
          recipientName: fullName,
          subject: inviteSubject,
          body: inviteBody,
          linkedEntityType: 'editor_candidate',
          linkedEntityId: String(candidate.id || ''),
          linkedEntityLabel: fullName,
          approvalStatus: sent ? 'approved' : 'pending',
          approvedByUid: sent ? actorUid : 'pending',
          idempotencyKey: dedupeKey,
          aiGenerated: true,
          followUpDueDate: addDaysIsoDate(3),
          windowExpiresAt: '',
          errorMessage: note,
          sentOrReceivedAt: nowIso,
          createdBy: actorUid,
        },
        serverTimeFields: ['createdAt', 'updatedAt'],
      });
      if (!sent && !failed) {
        draftsSavedCount += 1;
        disk.modules.hiring.draftsSaved += 1;
      }
    }
  }

  // Evaluate incoming editorApplications for test-edit invites & talent-pool recommendation
  const pendingApps = existingApplications
    .filter((a) => a.stage === 'submitted' || a.stage === 'screening' || a.stage === 'test_edit')
    .slice(0, 5);

  if (pendingApps.length > 0 && !abortFlags.get('hiring')) {
    try {
      const evalRes = await runStructuredGemini<{
        evaluations: Array<{
          applicationId: string;
          fitScore: number;
          recommendedStage: string;
          testBriefOrFeedback: string;
          inviteEmailSubject: string;
          inviteEmailBody: string;
        }>;
      }>({
        systemInstruction:
          'You are the Motionexa OS Editor Recruitment Evaluator. Score real editor applications objectively (0-100). For submitted/screening apps scoring >= 65, recommend "test_edit" with a crisp 30-second test-edit brief. For test_edit apps showing strong portfolio/notes and freelance readiness, recommend "recommended" to add to the freelance talent pool once CEO confirms terms.',
        userPrompt: `Evaluate these real Motionexa editor applications:\n${JSON.stringify(
          pendingApps.map((a) => ({
            applicationId: a.id,
            fullName: a.fullName,
            stage: a.stage,
            softwareSkills: a.softwareSkills,
            editingStyles: a.editingStyles,
            yearsExperience: a.yearsExperience,
            availabilityHoursPerWeek: a.availabilityHoursPerWeek,
            expectedRate: a.expectedRate,
            portfolioUrl: a.portfolioUrl,
            notes: String(a.notes || '').slice(0, 350),
          }))
        )}`,
        responseSchema: APPLICATION_EVAL_SCHEMA,
      });

      for (const ev of evalRes.data.evaluations || []) {
        const app = pendingApps.find((a) => a.id === ev.applicationId);
        if (!app) continue;
        const validNextStage =
          ev.recommendedStage === 'test_edit' ||
          ev.recommendedStage === 'recommended' ||
          ev.recommendedStage === 'screening'
            ? ev.recommendedStage
            : null;
        if (!validNextStage || validNextStage === app.stage) continue;

        appsAdvancedCount += 1;
        const updatedNotes = sanitizeStr(
          `${String(app.notes || '').trim()}\n[Auto-Eval ${ev.fitScore}/100 · ${nowIso.slice(0, 10)}]: ${ev.testBriefOrFeedback}`,
          2000
        );
        mutations.push({
          op: 'update',
          collection: 'editorApplications',
          docId: app.id,
          data: { stage: validNextStage, notes: updatedNotes },
          serverTimeFields: ['updatedAt'],
        });
        mutations.push({
          op: 'set',
          collection: 'recruitmentActivities',
          docId: makeSafeDocId('ract'),
          data: {
            candidateId: sanitizeStr(String(app.candidateId || ''), 128),
            applicationId: app.id,
            actorUid,
            actorName: sanitizeStr(actorName, 120),
            actorRole: 'ceo',
            eventType: validNextStage === 'test_edit' ? 'test_edit' : 'approval_queued',
            summary: sanitizeStr(
              `Auto-evaluated ${app.fullName} (${ev.fitScore}/100) → moved to ${validNextStage}. ${ev.testBriefOrFeedback}`,
              500
            ),
            sourceUrl: sanitizeStr(String(app.portfolioUrl || ''), 600),
          },
          serverTimeFields: ['createdAt'],
        });

        const appEmail = extractEmail(String(app.email || ''));
        const appDedupeKey = `auto_hire_app_${app.id}_${validNextStage}`;
        if (
          appEmail &&
          !isSuppressed(appEmail, 'email', suppressionList) &&
          !existingIdempotencyKeys.has(appDedupeKey)
        ) {
          mutations.push({
            op: 'set',
            collection: 'outreachMessages',
            docId: makeSafeDocId('omsg'),
            data: {
              channel: 'email',
              direction: 'outbound',
              status: 'draft',
              threadId: `auto_app_${app.id}`,
              providerMessageId: '',
              fromAddress: agencyEmail,
              toAddress: appEmail,
              recipientName: sanitizeStr(String(app.fullName || 'Applicant'), 140),
              subject: sanitizeStr(
                ev.inviteEmailSubject ||
                  `Motionexa Next Step: ${validNextStage === 'test_edit' ? 'Test Edit Brief' : 'Talent Pool Invitation'}`,
                240
              ),
              body: sanitizeStr(ev.inviteEmailBody || ev.testBriefOrFeedback, 4000),
              linkedEntityType: 'editor_application',
              linkedEntityId: app.id,
              linkedEntityLabel: sanitizeStr(String(app.fullName || 'Applicant'), 160),
              approvalStatus: 'pending',
              approvedByUid: 'pending',
              idempotencyKey: appDedupeKey,
              aiGenerated: true,
              followUpDueDate: addDaysIsoDate(3),
              windowExpiresAt: '',
              errorMessage: '',
              sentOrReceivedAt: nowIso,
              createdBy: actorUid,
            },
            serverTimeFields: ['createdAt', 'updatedAt'],
          });
          draftsSavedCount += 1;
        }
      }
    } catch {
      // Non-fatal
    }
  }

  addToDedupeIndex({
    editorPortfolioKeys: newPortfolioKeys,
    editorNames: newNames,
    sentEmailKeys: newSentKeys,
  });
  saveAutomationDiskState(disk);

  const summary = `Strategy #${chosenStrategy.number} (${chosenStrategy.name}) via ${researchResult.providerUsed}: discovered ${researchResult.candidatesFoundCount} portfolios, shortlisted ${shortlistedCount} (≥${ctrl.minQualifyScore}), sent ${invitesSentCount} invites, saved ${draftsSavedCount} drafts, evaluated ${appsAdvancedCount} applications.`;

  return {
    summary,
    metrics: {
      strategyId: chosenStrategy.id,
      strategyName: chosenStrategy.name,
      editorsDiscovered: researchResult.candidatesFoundCount,
      shortlisted: shortlistedCount,
      invitesSent: invitesSentCount,
      draftsSaved: draftsSavedCount,
      applicationsAdvanced: appsAdvancedCount,
      duplicatesSkipped: researchResult.duplicatesSkippedCount,
      provider: researchResult.providerUsed,
    },
    mutations,
    strategyId: chosenStrategy.id,
    strategyName: chosenStrategy.name,
    providerUsed: researchResult.providerUsed,
    queriesExecuted: researchResult.queriesExecuted,
    sourcesVerified: researchResult.sourcesCollectedCount,
    itemsDiscovered: researchResult.candidatesFoundCount,
    itemsQualified: shortlistedCount,
    duplicatesSkipped: researchResult.duplicatesSkippedCount,
    outreachSent: invitesSentCount,
    draftsSaved: draftsSavedCount,
    repliesSynced: 0,
    retries,
  };
}

const CLIENT_COMM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    drafts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          recipientEmail: { type: Type.STRING },
          recipientName: { type: Type.STRING },
          linkedEntityType: { type: Type.STRING },
          linkedEntityId: { type: Type.STRING },
          subject: { type: Type.STRING },
          body: { type: Type.STRING },
        },
        required: [
          'recipientEmail',
          'recipientName',
          'linkedEntityType',
          'linkedEntityId',
          'subject',
          'body',
        ],
      },
    },
  },
  required: ['summary', 'drafts'],
};

async function runClientCommunicationCycle(params: {
  ctrl: AutomationControlState;
  actorUid: string;
  idToken: string;
  workspace?: AutomationWorkspaceSnapshot;
}): Promise<CycleResult> {
  const { ctrl, actorUid, idToken, workspace } = params;
  rolloverDailyAutomationCounters();

  const [inquiries, clients, existingOutreach, suppressionList] = await Promise.all([
    safeLoadCollection('inquiries', idToken, workspace?.inquiries),
    safeLoadCollection('clients', idToken, workspace?.clients),
    safeLoadCollection('outreachMessages', idToken, workspace?.outreachMessages),
    safeLoadCollection('suppressionList', idToken, workspace?.suppressionList),
  ]);

  const mutations: ClientMutation[] = [];
  const nowIso = new Date().toISOString();
  const gmailLive = getGmailStatusSummary().status === 'CONNECTED';
  const igLive = getInstagramStatusSummary().status === 'CONNECTED';
  const agencyEmail = getPrimaryAgencyEmail();
  const knownProviderIds = new Set(
    existingOutreach.map((m) => String(m.providerMessageId || '')).filter(Boolean)
  );
  const existingKeys = new Set(
    existingOutreach.map((m) => String(m.idempotencyKey || '')).filter(Boolean)
  );

  let repliesSynced = 0;
  let draftsPrepared = 0;

  if (gmailLive && !abortFlags.get('client_communication')) {
    const syncRes = await syncRecentGmailMessages(15);
    if (syncRes.ok) {
      for (const msg of syncRes.messages) {
        if (msg.direction !== 'inbound' || knownProviderIds.has(msg.providerMessageId)) continue;
        const sender = msg.fromAddress.toLowerCase();
        const client = clients.find((c) => String(c.email || '').toLowerCase() === sender);
        if (!client) continue;
        repliesSynced += 1;
        ctrl.repliesReceived += 1;
        mutations.push({
          op: 'set',
          collection: 'outreachMessages',
          docId: makeSafeDocId('omsg'),
          data: {
            channel: 'email',
            direction: 'inbound',
            status: 'received',
            threadId: sanitizeStr(msg.threadId, 160),
            providerMessageId: sanitizeStr(msg.providerMessageId, 200),
            fromAddress: sanitizeStr(sender, 200),
            toAddress: agencyEmail,
            recipientName: sanitizeStr(String(client.clientName || msg.fromName), 140),
            subject: sanitizeStr(msg.subject, 240),
            body: sanitizeStr(msg.body, 4000),
            linkedEntityType: 'client',
            linkedEntityId: client.id,
            linkedEntityLabel: sanitizeStr(String(client.company || client.clientName), 160),
            approvalStatus: 'not_required',
            approvedByUid: actorUid,
            idempotencyKey: `gmail_client_in_${msg.providerMessageId}`,
            aiGenerated: false,
            followUpDueDate: '',
            windowExpiresAt: '',
            errorMessage: '',
            sentOrReceivedAt: msg.sentOrReceivedAt,
            createdBy: actorUid,
          },
          serverTimeFields: ['createdAt', 'updatedAt'],
        });
      }
    }
  }

  if (igLive && !abortFlags.get('client_communication')) {
    const igSync = await syncInstagramConversations();
    for (const msg of igSync.messages) {
      if (msg.direction !== 'inbound' || knownProviderIds.has(msg.providerMessageId)) continue;
      repliesSynced += 1;
      ctrl.repliesReceived += 1;
      mutations.push({
        op: 'set',
        collection: 'outreachMessages',
        docId: makeSafeDocId('omsg'),
        data: {
          channel: 'instagram',
          direction: 'inbound',
          status: 'received',
          threadId: sanitizeStr(msg.threadId, 160),
          providerMessageId: sanitizeStr(msg.providerMessageId, 200),
          fromAddress: sanitizeStr(msg.fromAddress, 200),
          toAddress: sanitizeStr(msg.toAddress, 200),
          recipientName: sanitizeStr(msg.recipientName, 140),
          subject: 'Instagram DM',
          body: sanitizeStr(msg.body, 4000),
          linkedEntityType: 'none',
          linkedEntityId: '',
          linkedEntityLabel: sanitizeStr(msg.recipientName, 160),
          approvalStatus: 'not_required',
          approvedByUid: actorUid,
          idempotencyKey: `ig_in_${msg.providerMessageId}`,
          aiGenerated: false,
          followUpDueDate: '',
          windowExpiresAt: sanitizeStr(msg.windowExpiresAt, 40),
          errorMessage: '',
          sentOrReceivedAt: msg.sentOrReceivedAt,
          createdBy: actorUid,
        },
        serverTimeFields: ['createdAt', 'updatedAt'],
      });
    }
  }

  const openInquiries = inquiries.filter((i) => i.status === 'new').slice(0, 4);
  if (openInquiries.length > 0 && !abortFlags.get('client_communication')) {
    try {
      const aiDrafts = await runStructuredGemini<{
        summary: string;
        drafts: Array<{
          recipientEmail: string;
          recipientName: string;
          linkedEntityType: string;
          linkedEntityId: string;
          subject: string;
          body: string;
        }>;
      }>({
        systemInstruction:
          'You are the Motionexa OS Client Communication Agent. Write concise, warm, agency-grade initial response drafts for new website inquiries. Keep under 130 words per email. Never promise discounts without CEO approval.',
        userPrompt: `Draft responses for these open Motionexa website inquiries:\n${JSON.stringify(
          openInquiries.map((i) => ({
            id: i.id,
            fullName: i.fullName,
            email: i.email,
            serviceOrRole: i.serviceOrRole,
            companyOrPortfolio: i.companyOrPortfolio,
            message: String(i.message || '').slice(0, 400),
          }))
        )}`,
        responseSchema: CLIENT_COMM_SCHEMA,
      });

      for (const d of aiDrafts.data.drafts || []) {
        const email = extractEmail(d.recipientEmail);
        const key = `auto_comm_inq_${d.linkedEntityId}_${currentUtcDay}`;
        if (!email || isSuppressed(email, 'email', suppressionList) || existingKeys.has(key)) continue;

        mutations.push({
          op: 'set',
          collection: 'outreachMessages',
          docId: makeSafeDocId('omsg'),
          data: {
            channel: 'email',
            direction: 'outbound',
            status: 'draft',
            threadId: `auto_comm_${d.linkedEntityId}`,
            providerMessageId: '',
            fromAddress: agencyEmail,
            toAddress: email,
            recipientName: sanitizeStr(d.recipientName || email, 140),
            subject: sanitizeStr(d.subject || 'Re: Your Motionexa Inquiry', 240),
            body: sanitizeStr(d.body, 4000),
            linkedEntityType: 'none',
            linkedEntityId: sanitizeStr(d.linkedEntityId, 128),
            linkedEntityLabel: sanitizeStr(d.recipientName || 'Inquiry', 160),
            approvalStatus: 'pending',
            approvedByUid: 'pending',
            idempotencyKey: key,
            aiGenerated: true,
            followUpDueDate: addDaysIsoDate(2),
            windowExpiresAt: '',
            errorMessage: '',
            sentOrReceivedAt: nowIso,
            createdBy: actorUid,
          },
          serverTimeFields: ['createdAt', 'updatedAt'],
        });
        draftsPrepared += 1;
      }
    } catch {
      // Preserve synced replies
    }
  }

  const summary = `Synced ${repliesSynced} live replies (${gmailLive ? 'Gmail live' : 'Gmail offline'} · ${igLive ? 'Instagram live' : 'Instagram offline'}) and prepared ${draftsPrepared} inquiry reply drafts.`;
  return {
    summary,
    metrics: {
      repliesSynced,
      draftsPrepared,
      openInquiriesChecked: openInquiries.length,
      gmailLive,
      igLive,
    },
    mutations,
    strategyId: 'client_communication',
    strategyName: 'Unified Inbox & Inquiry Triage',
    providerUsed: gmailLive ? 'gmail_api' : 'local_sync',
    queriesExecuted: [],
    sourcesVerified: openInquiries.length,
    itemsDiscovered: repliesSynced + openInquiries.length,
    itemsQualified: draftsPrepared,
    duplicatesSkipped: 0,
    outreachSent: 0,
    draftsSaved: draftsPrepared,
    repliesSynced,
    retries: 0,
  };
}

const PROJECT_AUDIT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    executiveSummary: { type: Type.STRING },
    alerts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          message: { type: Type.STRING },
          severity: { type: Type.STRING },
        },
        required: ['title', 'message', 'severity'],
      },
    },
  },
  required: ['executiveSummary', 'alerts'],
};

async function runProjectManagementCycle(params: {
  actorUid: string;
  idToken: string;
  workspace?: AutomationWorkspaceSnapshot;
}): Promise<CycleResult> {
  const { actorUid, idToken, workspace } = params;
  const projects = await safeLoadCollection('projects', idToken, workspace?.projects);
  const activeProjects = projects.filter(
    (p) => p.status !== 'COMPLETED' && p.status !== 'CANCELLED'
  );

  const today = new Date().toISOString().slice(0, 10);
  const overdue = activeProjects.filter((p) => p.deadline && String(p.deadline) < today);
  const unassigned = activeProjects.filter((p) => !p.editorUid || p.editorUid === 'unassigned');
  const paymentPending = activeProjects.filter((p) => p.paymentStatus !== 'paid');
  const revisionCapHit = activeProjects.filter(
    (p) => Number(p.revisionsUsed || 0) >= Number(p.revisionLimit || 2)
  );

  const mutations: ClientMutation[] = [];
  let alertsCreated = 0;
  let aiSummary = `Audited ${activeProjects.length} active projects: ${overdue.length} overdue, ${unassigned.length} unassigned, ${paymentPending.length} awaiting payment, ${revisionCapHit.length} at revision cap.`;

  if (activeProjects.length > 0 && !abortFlags.get('project_management')) {
    try {
      const audit = await runStructuredGemini<{
        executiveSummary: string;
        alerts: Array<{ title: string; message: string; severity: string }>;
      }>({
        systemInstruction:
          'You are the Motionexa OS Project Management Automation Agent. Summarize operational bottlenecks succinctly and emit at most 2 high-signal CEO alerts (severity: info | warning | urgent) only when real risks exist.',
        userPrompt: `Audit active Motionexa projects (${today}):\n${JSON.stringify(
          activeProjects.slice(0, 20).map((p) => ({
            code: p.projectCode,
            title: p.title,
            clientName: p.clientName,
            status: p.status,
            paymentStatus: p.paymentStatus,
            editorUid: p.editorUid,
            deadline: p.deadline,
            revisionsUsed: p.revisionsUsed,
            revisionLimit: p.revisionLimit,
          }))
        )}`,
        responseSchema: PROJECT_AUDIT_SCHEMA,
      });

      if (audit.data.executiveSummary) {
        aiSummary = sanitizeStr(audit.data.executiveSummary, 950);
      }
      for (const alert of (audit.data.alerts || []).slice(0, 2)) {
        const severity =
          alert.severity === 'urgent' || alert.severity === 'warning' ? alert.severity : 'info';
        mutations.push({
          op: 'set',
          collection: 'notifications',
          docId: makeSafeDocId('ntf'),
          data: {
            recipientUid: actorUid,
            title: sanitizeStr(`[Auto PM] ${alert.title}`, 140),
            message: sanitizeStr(alert.message, 500),
            severity,
            read: false,
            createdBy: actorUid,
          },
          serverTimeFields: ['createdAt', 'updatedAt'],
        });
        alertsCreated += 1;
      }
    } catch {
      // Deterministic audit summary still succeeds
    }
  }

  return {
    summary: aiSummary,
    metrics: {
      activeProjects: activeProjects.length,
      overdueCount: overdue.length,
      unassignedCount: unassigned.length,
      paymentPendingCount: paymentPending.length,
      revisionCapCount: revisionCapHit.length,
      alertsCreated,
    },
    mutations,
    strategyId: 'project_management',
    strategyName: 'Active Project Risk & SLA Audit',
    providerUsed: 'firestore_audit',
    queriesExecuted: [],
    sourcesVerified: activeProjects.length,
    itemsDiscovered: activeProjects.length,
    itemsQualified: alertsCreated,
    duplicatesSkipped: 0,
    outreachSent: 0,
    draftsSaved: 0,
    repliesSynced: 0,
    retries: 0,
  };
}

// ============================================================================
// PUBLIC ENGINE COMMANDS: START, START BOTH, STOP, STOP ALL, BACKGROUND WORKER
// ============================================================================

async function executeModuleWork(params: {
  moduleKey: AutomationModuleKey;
  trigger: 'manual_start' | 'scheduled_tick' | 'cron_tick' | 'boot_resume';
  actorUid: string;
  actorName: string;
  idToken: string;
  workspace?: AutomationWorkspaceSnapshot;
  forceStrategyId?: string;
}): Promise<{
  ok: boolean;
  control: AutomationControlState;
  run: AutomationRunSummary;
  clientMutations: ClientMutation[];
  errorMessage?: string;
}> {
  const { moduleKey, trigger, actorUid, actorName, idToken, workspace, forceStrategyId } = params;
  const ctrl = controlsMap.get(moduleKey)!;
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const runId = makeSafeDocId('arun');
  const executionId = `exec_${moduleKey}_${Date.now().toString(36)}`;
  const isBackgroundTick = trigger !== 'manual_start';

  ctrl.inFlight = true;
  abortFlags.set(moduleKey, false);

  try {
    let outcome: CycleResult;
    if (moduleKey === 'leads') {
      outcome = await runLeadsAutomationCycle({
        ctrl,
        actorUid,
        actorName,
        idToken,
        workspace,
        forceStrategyId,
      });
    } else if (moduleKey === 'hiring') {
      outcome = await runHiringAutomationCycle({
        ctrl,
        actorUid,
        actorName,
        idToken,
        workspace,
        forceStrategyId,
      });
    } else if (moduleKey === 'client_communication') {
      outcome = await runClientCommunicationCycle({ ctrl, actorUid, idToken, workspace });
    } else {
      outcome = await runProjectManagementCycle({ actorUid, idToken, workspace });
    }

    const finishedMs = Date.now();
    const finishedAt = new Date(finishedMs).toISOString();
    const durationMs = Math.max(1, finishedMs - startedMs);

    const disk = loadAutomationDiskState();
    const storeMod = disk.modules[toStoreId(moduleKey)];
    storeMod.totalDurationMs += durationMs;

    // Check if CEO hit STOP while execution was in flight
    if (abortFlags.get(moduleKey)) {
      ctrl.status = 'OFF';
      ctrl.enabled = false;
      ctrl.nextRunAt = '';
      ctrl.inFlight = false;
      ctrl.lastRunAt = finishedAt;
      ctrl.lastSummary = `Stopped by CEO mid-cycle. Existing discovered data preserved.`;
      syncControlToDisk(ctrl);

      const stoppedRun: AutomationRunSummary = {
        id: runId,
        executionId,
        moduleKey,
        status: 'stopped',
        trigger,
        summary: ctrl.lastSummary,
        errorMessage: '',
        metricsJson: JSON.stringify(outcome.metrics).slice(0, 1450),
        startedAt,
        finishedAt,
        durationMs,
        retries: outcome.retries,
        strategyId: outcome.strategyId,
        strategyName: outcome.strategyName,
        providerUsed: outcome.providerUsed,
        triggeredByUid: actorUid,
      };
      appendDurableRunRecord({
        id: runId,
        executionId,
        moduleId: toStoreId(moduleKey),
        status: 'stopped',
        startedAt,
        completedAt: finishedAt,
        durationMs,
        retries: outcome.retries,
        strategyId: outcome.strategyId,
        strategyName: outcome.strategyName,
        providerUsed: outcome.providerUsed,
        queriesExecuted: outcome.queriesExecuted,
        sourcesVerified: outcome.sourcesVerified,
        itemsDiscovered: outcome.itemsDiscovered,
        itemsQualified: outcome.itemsQualified,
        duplicatesSkipped: outcome.duplicatesSkipped,
        outreachSent: outcome.outreachSent,
        draftsSaved: outcome.draftsSaved,
        repliesSynced: outcome.repliesSynced,
        summary: ctrl.lastSummary,
        errorMessage: '',
        triggeredBy: actorUid,
      });

      const controlMuts = await persistControlDoc(ctrl, actorUid, idToken);
      const pending = await persistMutationsServerFirst(
        [makeRunMutation(stoppedRun)],
        idToken,
        isBackgroundTick
      );
      return {
        ok: true,
        control: { ...ctrl, hasActiveTimer: Boolean(workerHeartbeatTimer) },
        run: stoppedRun,
        clientMutations: [...controlMuts, ...pending],
      };
    }

    // Verified execution succeeded -> persist RUNNING & schedule next run timestamp
    ctrl.status = 'RUNNING';
    ctrl.enabled = true;
    ctrl.inFlight = false;
    ctrl.lastRunAt = finishedAt;
    ctrl.nextRunAt = new Date(finishedMs + clampNum(ctrl.intervalMinutes, 5, 1440) * 60_000).toISOString();
    ctrl.lastSummary = sanitizeStr(outcome.summary, 1000);
    ctrl.lastError = '';
    ctrl.totalRuns += 1;
    ctrl.totalRetries += outcome.retries;
    ctrl.avgDurationMs = Math.round(storeMod.totalDurationMs / Math.max(1, ctrl.totalRuns));
    ctrl.updatedBy = actorUid;
    syncControlToDisk(ctrl);

    const run: AutomationRunSummary = {
      id: runId,
      executionId,
      moduleKey,
      status: 'completed',
      trigger,
      summary: ctrl.lastSummary,
      errorMessage: '',
      metricsJson: JSON.stringify(outcome.metrics).slice(0, 1450),
      startedAt,
      finishedAt,
      durationMs,
      retries: outcome.retries,
      strategyId: outcome.strategyId,
      strategyName: outcome.strategyName,
      providerUsed: outcome.providerUsed,
      triggeredByUid: actorUid,
    };

    appendDurableRunRecord({
      id: runId,
      executionId,
      moduleId: toStoreId(moduleKey),
      status: 'completed',
      startedAt,
      completedAt: finishedAt,
      durationMs,
      retries: outcome.retries,
      strategyId: outcome.strategyId,
      strategyName: outcome.strategyName,
      providerUsed: outcome.providerUsed,
      queriesExecuted: outcome.queriesExecuted,
      sourcesVerified: outcome.sourcesVerified,
      itemsDiscovered: outcome.itemsDiscovered,
      itemsQualified: outcome.itemsQualified,
      duplicatesSkipped: outcome.duplicatesSkipped,
      outreachSent: outcome.outreachSent,
      draftsSaved: outcome.draftsSaved,
      repliesSynced: outcome.repliesSynced,
      summary: ctrl.lastSummary,
      errorMessage: '',
      triggeredBy: actorUid,
    });

    const activityMut: ClientMutation = {
      op: 'set',
      collection: 'activityLogs',
      docId: makeSafeDocId('log'),
      data: {
        actorUid,
        actorName: sanitizeStr(actorName, 120),
        actorRole: 'ceo',
        category: 'agent',
        action: `Automation ${trigger === 'manual_start' ? 'Started' : 'Worker Cycle'}: ${moduleKey}`,
        details: sanitizeStr(ctrl.lastSummary, 500),
      },
      serverTimeFields: ['createdAt'],
    };

    const controlMuts = await persistControlDoc(ctrl, actorUid, idToken);
    const pendingDataMuts = await persistMutationsServerFirst(
      [...outcome.mutations, makeRunMutation(run), activityMut],
      idToken,
      isBackgroundTick
    );

    logAgentEvent({
      requestId: executionId,
      uid: actorUid,
      detectedRole: 'ceo',
      agentSlug: moduleKey,
      operation: `AUTOMATION_${trigger.toUpperCase()}`,
      httpStatus: 200,
      message: ctrl.lastSummary,
    });

    return {
      ok: true,
      control: { ...ctrl, hasActiveTimer: Boolean(workerHeartbeatTimer) },
      run,
      clientMutations: [...controlMuts, ...pendingDataMuts],
    };
  } catch (err) {
    const finishedMs = Date.now();
    const finishedAt = new Date(finishedMs).toISOString();
    const durationMs = Math.max(1, finishedMs - startedMs);
    const errMsg = sanitizeStr(
      err instanceof Error ? err.message : 'Automation execution failed.',
      500
    );

    ctrl.inFlight = false;
    ctrl.lastRunAt = finishedAt;
    ctrl.lastError = errMsg;
    ctrl.failedTasksCount += 1;
    ctrl.updatedBy = actorUid;

    // On manual start failure, revert cleanly to OFF (never fake RUNNING!).
    // On background scheduled tick failure due to quota/rate limit, schedule backoff retry instead of silently crashing unless quota exhausted.
    const isQuotaStop =
      errMsg.includes('Daily') ||
      errMsg.includes('quota') ||
      errMsg.includes('PAUSED') ||
      errMsg.includes('conservation cap');

    if (trigger === 'manual_start' || isQuotaStop) {
      ctrl.status = 'OFF';
      ctrl.enabled = false;
      ctrl.nextRunAt = '';
    } else {
      // Transient background error -> keep RUNNING with 20-minute exponential backoff retry
      ctrl.nextRunAt = new Date(finishedMs + 20 * 60_000).toISOString();
    }
    syncControlToDisk(ctrl);

    const failedRun: AutomationRunSummary = {
      id: runId,
      executionId,
      moduleKey,
      status: 'failed',
      trigger,
      summary: `Automation halted (${moduleKey}): ${errMsg}`,
      errorMessage: errMsg,
      metricsJson: '{}',
      startedAt,
      finishedAt,
      durationMs,
      retries: 1,
      strategyId: ctrl.lastStrategyId || moduleKey,
      strategyName: ctrl.lastStrategyName || moduleKey,
      providerUsed: 'none',
      triggeredByUid: actorUid,
    };

    appendDurableRunRecord({
      id: runId,
      executionId,
      moduleId: toStoreId(moduleKey),
      status: 'failed',
      startedAt,
      completedAt: finishedAt,
      durationMs,
      retries: 1,
      strategyId: ctrl.lastStrategyId || moduleKey,
      strategyName: ctrl.lastStrategyName || moduleKey,
      providerUsed: 'none',
      queriesExecuted: [],
      sourcesVerified: 0,
      itemsDiscovered: 0,
      itemsQualified: 0,
      duplicatesSkipped: 0,
      outreachSent: 0,
      draftsSaved: 0,
      repliesSynced: 0,
      summary: failedRun.summary,
      errorMessage: errMsg,
      triggeredBy: actorUid,
    });

    const controlMuts = await persistControlDoc(ctrl, actorUid, idToken);
    const pending = await persistMutationsServerFirst(
      [makeRunMutation(failedRun)],
      idToken,
      isBackgroundTick
    );

    logAgentError({
      requestId: executionId,
      uid: actorUid,
      detectedRole: 'ceo',
      agentSlug: moduleKey,
      operation: `AUTOMATION_${trigger.toUpperCase()}`,
      errorCode: 'AUTOMATION_EXECUTION_FAILED',
      httpStatus: 400,
      message: errMsg,
    });

    return {
      ok: false,
      control: { ...ctrl, hasActiveTimer: Boolean(workerHeartbeatTimer) },
      run: failedRun,
      clientMutations: [...controlMuts, ...pending],
      errorMessage: errMsg,
    };
  }
}

export async function startAutomationModule(params: {
  moduleKey: AutomationModuleKey;
  actorUid: string;
  actorName: string;
  idToken: string;
  workspace?: AutomationWorkspaceSnapshot;
  forceStrategyId?: string;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  control: AutomationControlState;
  run?: AutomationRunSummary;
  clientMutations: ClientMutation[];
  message: string;
}> {
  const { moduleKey, actorUid, actorName, idToken, workspace, forceStrategyId } = params;
  initAutomationWorkerOnBoot();
  refreshCeoRuntimeSession({ uid: actorUid, name: actorName, idToken });
  await hydrateAutomationControlsFromFirestore(actorUid, idToken);

  const ctrl = controlsMap.get(moduleKey)!;
  if (ctrl.inFlight || ctrl.status === 'STARTING') {
    return {
      ok: false,
      httpStatus: 409,
      control: { ...ctrl, hasActiveTimer: Boolean(workerHeartbeatTimer) },
      clientMutations: [],
      message: `${moduleKey} automation is already starting or running a cycle. Duplicate job prevented.`,
    };
  }

  ctrl.status = 'STARTING';
  ctrl.enabled = false;
  ctrl.lastError = '';
  ctrl.updatedBy = actorUid;
  syncControlToDisk(ctrl);

  const result = await executeModuleWork({
    moduleKey,
    trigger: 'manual_start',
    actorUid,
    actorName,
    idToken,
    workspace,
    forceStrategyId,
  });

  if (!result.ok) {
    return {
      ok: false,
      httpStatus: 400,
      control: result.control,
      run: result.run,
      clientMutations: result.clientMutations,
      message: result.errorMessage || `Failed to verify ${moduleKey} automation execution.`,
    };
  }

  return {
    ok: true,
    httpStatus: 200,
    control: result.control,
    run: result.run,
    clientMutations: result.clientMutations,
    message: result.control.lastSummary,
  };
}

/**
 * AUTOMATE BOTH: Starts Leads & Hiring independently and returns both real results.
 */
export async function startBothAutomations(params: {
  actorUid: string;
  actorName: string;
  idToken: string;
  workspace?: AutomationWorkspaceSnapshot;
}): Promise<{
  ok: boolean;
  leadsResult: Awaited<ReturnType<typeof startAutomationModule>>;
  hiringResult: Awaited<ReturnType<typeof startAutomationModule>>;
  clientMutations: ClientMutation[];
  message: string;
}> {
  const leadsResult = await startAutomationModule({
    moduleKey: 'leads',
    actorUid: params.actorUid,
    actorName: params.actorName,
    idToken: params.idToken,
    workspace: params.workspace,
  });

  const hiringResult = await startAutomationModule({
    moduleKey: 'hiring',
    actorUid: params.actorUid,
    actorName: params.actorName,
    idToken: params.idToken,
    workspace: params.workspace,
  });

  const ok = leadsResult.ok || hiringResult.ok;
  const message = `AUTOMATE BOTH complete — Leads: ${leadsResult.ok ? 'RUNNING' : 'FAILED'} (${leadsResult.message.slice(0, 140)}) | Hiring: ${hiringResult.ok ? 'RUNNING' : 'FAILED'} (${hiringResult.message.slice(0, 140)})`;

  return {
    ok,
    leadsResult,
    hiringResult,
    clientMutations: [...leadsResult.clientMutations, ...hiringResult.clientMutations],
    message,
  };
}

export async function stopAutomationModule(params: {
  moduleKey: AutomationModuleKey;
  actorUid: string;
  actorName: string;
  idToken: string;
  trigger?: 'manual_stop' | 'stop_all';
  workspace?: AutomationWorkspaceSnapshot;
}): Promise<{
  ok: boolean;
  control: AutomationControlState;
  cancelledDraftsCount: number;
  clientMutations: ClientMutation[];
  message: string;
}> {
  const { moduleKey, actorUid, actorName, idToken, workspace } = params;
  const trigger = params.trigger || 'manual_stop';
  refreshCeoRuntimeSession({ uid: actorUid, name: actorName, idToken });

  const ctrl = controlsMap.get(moduleKey)!;
  abortFlags.set(moduleKey, true);

  const nowIso = new Date().toISOString();
  ctrl.status = 'OFF';
  ctrl.enabled = false;
  ctrl.nextRunAt = '';
  ctrl.updatedBy = actorUid;

  const disk = loadAutomationDiskState();
  // If stopping leads, also pause pending automatic follow-up timers cleanly
  if (moduleKey === 'leads') {
    for (const fu of Object.values(disk.followUps)) {
      if (!fu.stoppedReason) {
        fu.stoppedReason = 'manual_stop';
        fu.nextFollowUpAt = '';
      }
    }
    saveAutomationDiskState(disk);
  }

  const keyPrefix =
    moduleKey === 'leads'
      ? 'auto_lead_'
      : moduleKey === 'hiring'
      ? 'auto_hire_'
      : moduleKey === 'client_communication'
      ? 'auto_comm_'
      : '';

  const outreachRows = keyPrefix
    ? await safeLoadCollection('outreachMessages', idToken, workspace?.outreachMessages)
    : [];

  const cancelMutations: ClientMutation[] = [];
  let cancelledDraftsCount = 0;

  if (keyPrefix) {
    for (const msg of outreachRows) {
      const idem = String(msg.idempotencyKey || '');
      const status = String(msg.status || '');
      if (
        idem.startsWith(keyPrefix) &&
        (status === 'draft' || status === 'pending_approval')
      ) {
        cancelledDraftsCount += 1;
        cancelMutations.push({
          op: 'update',
          collection: 'outreachMessages',
          docId: msg.id,
          data: {
            status: 'suppressed',
            approvalStatus: 'rejected',
            approvedByUid: actorUid,
            errorMessage:
              'Cancelled by CEO STOP AUTOMATION. Existing leads, research, and already-sent messages were preserved.',
          },
          serverTimeFields: ['updatedAt'],
        });
      }
    }
  }

  ctrl.lastSummary = sanitizeStr(
    `Stopped by CEO at ${nowIso.slice(11, 19)} UTC. ${cancelledDraftsCount} pending unsent automated draft(s) cancelled. Existing leads, research, and logs preserved (messages already sent cannot be recalled).`,
    1000
  );
  syncControlToDisk(ctrl);

  const stopRunId = makeSafeDocId('arun');
  const stopRun: AutomationRunSummary = {
    id: stopRunId,
    executionId: `stop_${moduleKey}_${Date.now().toString(36)}`,
    moduleKey,
    status: 'stopped',
    trigger,
    summary: ctrl.lastSummary,
    errorMessage: '',
    metricsJson: JSON.stringify({ cancelledDraftsCount }),
    startedAt: nowIso,
    finishedAt: nowIso,
    durationMs: 1,
    retries: 0,
    strategyId: 'manual_stop',
    strategyName: 'CEO Stop Command',
    providerUsed: 'none',
    triggeredByUid: actorUid,
  };

  appendDurableRunRecord({
    id: stopRunId,
    executionId: stopRun.executionId,
    moduleId: toStoreId(moduleKey),
    status: 'stopped',
    startedAt: nowIso,
    completedAt: nowIso,
    durationMs: 1,
    retries: 0,
    strategyId: 'manual_stop',
    strategyName: 'CEO Stop Command',
    providerUsed: 'none',
    queriesExecuted: [],
    sourcesVerified: 0,
    itemsDiscovered: 0,
    itemsQualified: 0,
    duplicatesSkipped: 0,
    outreachSent: 0,
    draftsSaved: 0,
    repliesSynced: 0,
    summary: ctrl.lastSummary,
    errorMessage: '',
    triggeredBy: actorUid,
  });

  const activityMut: ClientMutation = {
    op: 'set',
    collection: 'activityLogs',
    docId: makeSafeDocId('log'),
    data: {
      actorUid,
      actorName: sanitizeStr(actorName, 120),
      actorRole: 'ceo',
      category: 'agent',
      action: `Automation Stopped: ${moduleKey}`,
      details: sanitizeStr(ctrl.lastSummary, 500),
    },
    serverTimeFields: ['createdAt'],
  };

  const controlMuts = await persistControlDoc(ctrl, actorUid, idToken);
  const pending = await persistMutationsServerFirst(
    [...cancelMutations, makeRunMutation(stopRun), activityMut],
    idToken,
    false
  );

  logAgentEvent({
    requestId: stopRun.executionId,
    uid: actorUid,
    detectedRole: 'ceo',
    agentSlug: moduleKey,
    operation: 'AUTOMATION_STOP',
    httpStatus: 200,
    message: ctrl.lastSummary,
  });

  return {
    ok: true,
    control: { ...ctrl, hasActiveTimer: Boolean(workerHeartbeatTimer) },
    cancelledDraftsCount,
    clientMutations: [...controlMuts, ...pending],
    message: ctrl.lastSummary,
  };
}

export async function stopAllAutomations(params: {
  actorUid: string;
  actorName: string;
  idToken: string;
  workspace?: AutomationWorkspaceSnapshot;
}): Promise<{
  ok: boolean;
  totalCancelledDrafts: number;
  clientMutations: ClientMutation[];
  message: string;
}> {
  let totalCancelledDrafts = 0;
  const allMutations: ClientMutation[] = [];

  for (const moduleKey of AUTOMATION_MODULES) {
    const res = await stopAutomationModule({
      moduleKey,
      actorUid: params.actorUid,
      actorName: params.actorName,
      idToken: params.idToken,
      trigger: 'stop_all',
      workspace: params.workspace,
    });
    totalCancelledDrafts += res.cancelledDraftsCount;
    allMutations.push(...res.clientMutations);
  }

  return {
    ok: true,
    totalCancelledDrafts,
    clientMutations: allMutations,
    message: `All 4 automations stopped immediately. ${totalCancelledDrafts} pending unsent automated draft(s) cancelled. Existing leads, candidates, research results, and logs preserved (messages already sent cannot be recalled).`,
  };
}
