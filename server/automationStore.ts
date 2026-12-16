import fs from 'node:fs';
import path from 'node:path';
import type { ClientMutation } from './firestoreRest.ts';
import {
  ALL_STRATEGIES,
  createDefaultPerformanceRecord,
  type StrategyPerformanceRecord,
} from './research/strategyPlanner.ts';

export type AutomationModuleId = 'leads' | 'hiring' | 'communication' | 'projects';
export type AutomationStatusState = 'OFF' | 'STARTING' | 'RUNNING';

export interface DurableModuleState {
  moduleId: AutomationModuleId;
  label: string;
  agentName: string;
  status: AutomationStatusState;
  enabled: boolean;
  cadenceMinutes: number;
  dailyLimit: number;
  usedToday: number;
  utcDay: string;
  autoSendGmail: boolean;
  lastRunAt: string;
  nextRunAt: string;
  startedAt: string;
  stoppedAt: string;
  lastSummary: string;
  lastError: string;
  totalRuns: number;
  failedRuns: number;
  totalRetries: number;
  totalDurationMs: number;
  itemsDiscovered: number;
  itemsQualified: number;
  sourcesVerified: number;
  queriesExecuted: number;
  outreachSent: number;
  draftsSaved: number;
  repliesReceived: number;
  applicationsTracked: number;
  followUpsScheduled: number;
  lastStrategyId: string;
  lastStrategyName: string;
}

export interface DurableAutomationRunRecord {
  id: string;
  executionId: string;
  moduleId: AutomationModuleId;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  retries: number;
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
  summary: string;
  errorMessage: string;
  triggeredBy: string;
}

export interface FollowUpTrackerEntry {
  leadId: string;
  brandName: string;
  recipientEmail: string;
  industry: string;
  recommendedService: string;
  subject: string;
  threadId: string;
  lastProviderMessageId: string;
  firstSentAt: string;
  lastSentAt: string;
  followUpCount: number; // Max 2 polite follow-ups
  nextFollowUpAt: string;
  stoppedReason: '' | 'replied' | 'unsubscribed' | 'max_followups_reached' | 'manual_stop';
}

export interface GmailOutreachTelemetry {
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

export interface AutomationDedupeIndex {
  leadDomains: string[];
  leadBrands: string[];
  leadEmails: string[];
  editorPortfolioKeys: string[];
  editorNames: string[];
  sentEmailKeys: string[];
}

export interface DurableAutomationDiskState {
  version: 2;
  updatedAt: string;
  lastOwnerUid: string;
  lastOwnerName: string;
  emailOutreachPaused: boolean;
  emailOutreachPausedAt: string;
  modules: Record<AutomationModuleId, DurableModuleState>;
  strategies: Record<string, StrategyPerformanceRecord>;
  recentRuns: DurableAutomationRunRecord[];
  followUps: Record<string, FollowUpTrackerEntry>;
  gmailTelemetry: GmailOutreachTelemetry;
  dedupe: AutomationDedupeIndex;
  pendingOutbox: ClientMutation[];
}

const STATE_FILE_PATH = path.resolve(process.cwd(), '.motionexa-automation-state.json');
const MAX_RECENT_RUNS = 80;
const MAX_OUTBOX_MUTATIONS = 300;
const MAX_DEDUPE_PER_LIST = 1500;

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function createDefaultModule(
  moduleId: AutomationModuleId,
  label: string,
  agentName: string,
  cadenceMinutes: number,
  dailyLimit: number,
  autoSendGmail: boolean
): DurableModuleState {
  return {
    moduleId,
    label,
    agentName,
    status: 'OFF',
    enabled: false,
    cadenceMinutes,
    dailyLimit,
    usedToday: 0,
    utcDay: todayUtc(),
    autoSendGmail,
    lastRunAt: '',
    nextRunAt: '',
    startedAt: '',
    stoppedAt: '',
    lastSummary: 'Automation is OFF. Click the module Start button to begin continuous autonomous execution.',
    lastError: '',
    totalRuns: 0,
    failedRuns: 0,
    totalRetries: 0,
    totalDurationMs: 0,
    itemsDiscovered: 0,
    itemsQualified: 0,
    sourcesVerified: 0,
    queriesExecuted: 0,
    outreachSent: 0,
    draftsSaved: 0,
    repliesReceived: 0,
    applicationsTracked: 0,
    followUpsScheduled: 0,
    lastStrategyId: '',
    lastStrategyName: '',
  };
}

function createDefaultStrategiesMap(): Record<string, StrategyPerformanceRecord> {
  const map: Record<string, StrategyPerformanceRecord> = {};
  for (const s of ALL_STRATEGIES) {
    map[s.id] = createDefaultPerformanceRecord(s.id);
  }
  return map;
}

export function createInitialDiskState(): DurableAutomationDiskState {
  return {
    version: 2,
    updatedAt: new Date().toISOString(),
    lastOwnerUid: 'ceo_worker',
    lastOwnerName: 'Motionexa CEO Automation Worker',
    emailOutreachPaused: false,
    emailOutreachPausedAt: '',
    modules: {
      leads: createDefaultModule('leads', 'AUTOMATE LEADS', 'Client Acquisition Agent', 15, 25, true),
      hiring: createDefaultModule('hiring', 'AUTOMATE HIRING', 'Editor Recruitment Agent', 20, 20, true),
      communication: createDefaultModule(
        'communication',
        'AUTOMATE CLIENT COMMUNICATION',
        'Client Communication Agent',
        15,
        25,
        false
      ),
      projects: createDefaultModule(
        'projects',
        'AUTOMATE PROJECT MANAGEMENT',
        'Project Management Agent',
        30,
        20,
        false
      ),
    },
    strategies: createDefaultStrategiesMap(),
    recentRuns: [],
    followUps: {},
    gmailTelemetry: {
      verifiedBusinessEmailsFound: 0,
      emailsSentCount: 0,
      emailsFailedCount: 0,
      emailsSavedAsDraftsCount: 0,
      repliesReceivedCount: 0,
      interestedResponsesCount: 0,
      unsubscribesDetectedCount: 0,
      followUpsSentCount: 0,
      gmailErrorsCount: 0,
      lastGmailError: '',
      lastSentAt: '',
      lastTestEmailAt: '',
      lastTestEmailTo: '',
      lastTestEmailMessageId: '',
      lastTestEmailError: '',
    },
    dedupe: {
      leadDomains: [],
      leadBrands: [],
      leadEmails: [],
      editorPortfolioKeys: [],
      editorNames: [],
      sentEmailKeys: [],
    },
    pendingOutbox: [],
  };
}

let cachedState: DurableAutomationDiskState | null = null;

function mergeWithDefaults(parsed: Partial<DurableAutomationDiskState>): DurableAutomationDiskState {
  const base = createInitialDiskState();
  const merged: DurableAutomationDiskState = {
    ...base,
    ...parsed,
    version: 2,
    modules: {
      leads: { ...base.modules.leads, ...(parsed.modules?.leads || {}) },
      hiring: { ...base.modules.hiring, ...(parsed.modules?.hiring || {}) },
      communication: { ...base.modules.communication, ...(parsed.modules?.communication || {}) },
      projects: { ...base.modules.projects, ...(parsed.modules?.projects || {}) },
    },
    strategies: {
      ...base.strategies,
      ...(parsed.strategies || {}),
    },
    recentRuns: Array.isArray(parsed.recentRuns) ? parsed.recentRuns.slice(0, MAX_RECENT_RUNS) : [],
    followUps: parsed.followUps && typeof parsed.followUps === 'object' ? parsed.followUps : {},
    gmailTelemetry: {
      ...base.gmailTelemetry,
      ...(parsed.gmailTelemetry || {}),
    },
    dedupe: {
      leadDomains: Array.isArray(parsed.dedupe?.leadDomains) ? parsed.dedupe!.leadDomains : [],
      leadBrands: Array.isArray(parsed.dedupe?.leadBrands) ? parsed.dedupe!.leadBrands : [],
      leadEmails: Array.isArray(parsed.dedupe?.leadEmails) ? parsed.dedupe!.leadEmails : [],
      editorPortfolioKeys: Array.isArray(parsed.dedupe?.editorPortfolioKeys)
        ? parsed.dedupe!.editorPortfolioKeys
        : [],
      editorNames: Array.isArray(parsed.dedupe?.editorNames) ? parsed.dedupe!.editorNames : [],
      sentEmailKeys: Array.isArray(parsed.dedupe?.sentEmailKeys) ? parsed.dedupe!.sentEmailKeys : [],
    },
    pendingOutbox: Array.isArray(parsed.pendingOutbox)
      ? parsed.pendingOutbox.slice(-MAX_OUTBOX_MUTATIONS)
      : [],
  };

  // Ensure every strategy in the 70-strategy catalog exists
  for (const s of ALL_STRATEGIES) {
    if (!merged.strategies[s.id]) {
      merged.strategies[s.id] = createDefaultPerformanceRecord(s.id);
    }
  }

  return merged;
}

export function loadAutomationDiskState(): DurableAutomationDiskState {
  if (cachedState) return cachedState;
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      const raw = fs.readFileSync(STATE_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DurableAutomationDiskState>;
      cachedState = mergeWithDefaults(parsed);
      return cachedState;
    }
  } catch {
    // Corrupted state falls back safely to clean defaults (all OFF)
  }
  cachedState = createInitialDiskState();
  return cachedState;
}

export function saveAutomationDiskState(state?: DurableAutomationDiskState): void {
  const target = state || loadAutomationDiskState();
  target.updatedAt = new Date().toISOString();
  cachedState = target;
  try {
    const tmpPath = `${STATE_FILE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(target, null, 2), 'utf8');
    fs.renameSync(tmpPath, STATE_FILE_PATH);
  } catch {
    // Non-fatal in read-only environments
  }
}

export function rolloverModuleDailyCounters(state: DurableAutomationDiskState): void {
  const today = todayUtc();
  let changed = false;
  for (const mod of Object.values(state.modules)) {
    if (mod.utcDay !== today) {
      mod.utcDay = today;
      mod.usedToday = 0;
      changed = true;
    }
  }
  if (changed) saveAutomationDiskState(state);
}

export function appendDurableRunRecord(record: DurableAutomationRunRecord): void {
  const state = loadAutomationDiskState();
  const idx = state.recentRuns.findIndex((r) => r.id === record.id);
  if (idx >= 0) {
    state.recentRuns[idx] = record;
  } else {
    state.recentRuns.unshift(record);
  }
  if (state.recentRuns.length > MAX_RECENT_RUNS) {
    state.recentRuns = state.recentRuns.slice(0, MAX_RECENT_RUNS);
  }
  saveAutomationDiskState(state);
}

export function enqueuePendingOutboxMutations(mutations: ClientMutation[]): void {
  if (!mutations.length) return;
  const state = loadAutomationDiskState();
  const byKey = new Map<string, ClientMutation>();
  for (const existing of state.pendingOutbox) {
    byKey.set(`${existing.collection}:${existing.docId}`, existing);
  }
  for (const m of mutations) {
    byKey.set(`${m.collection}:${m.docId}`, m);
  }
  state.pendingOutbox = Array.from(byKey.values()).slice(-MAX_OUTBOX_MUTATIONS);
  saveAutomationDiskState(state);
}

export function drainPendingOutboxMutations(): ClientMutation[] {
  const state = loadAutomationDiskState();
  if (state.pendingOutbox.length === 0) return [];
  const drained = [...state.pendingOutbox];
  state.pendingOutbox = [];
  saveAutomationDiskState(state);
  return drained;
}

export function addToDedupeIndex(updates: {
  leadDomains?: string[];
  leadBrands?: string[];
  leadEmails?: string[];
  editorPortfolioKeys?: string[];
  editorNames?: string[];
  sentEmailKeys?: string[];
}): void {
  const state = loadAutomationDiskState();
  const mergeUnique = (existing: string[], incoming?: string[]) => {
    if (!incoming || incoming.length === 0) return existing;
    const set = new Set(existing);
    for (const v of incoming) {
      const clean = String(v || '').trim().toLowerCase();
      if (clean) set.add(clean);
    }
    return Array.from(set).slice(-MAX_DEDUPE_PER_LIST);
  };

  state.dedupe.leadDomains = mergeUnique(state.dedupe.leadDomains, updates.leadDomains);
  state.dedupe.leadBrands = mergeUnique(state.dedupe.leadBrands, updates.leadBrands);
  state.dedupe.leadEmails = mergeUnique(state.dedupe.leadEmails, updates.leadEmails);
  state.dedupe.editorPortfolioKeys = mergeUnique(
    state.dedupe.editorPortfolioKeys,
    updates.editorPortfolioKeys
  );
  state.dedupe.editorNames = mergeUnique(state.dedupe.editorNames, updates.editorNames);
  state.dedupe.sentEmailKeys = mergeUnique(state.dedupe.sentEmailKeys, updates.sentEmailKeys);
  saveAutomationDiskState(state);
}

export function recordStrategyExecutionOutcome(params: {
  strategyId: string;
  queriesExecuted: number;
  sourcesFound: number;
  verifiedCount: number;
  qualifiedSaved: number;
  duplicatesSkipped: number;
  failed: boolean;
  emailsSent?: number;
  repliesReceived?: number;
  lastQueryUsed?: string;
  lastError?: string;
}): void {
  const state = loadAutomationDiskState();
  const perf =
    state.strategies[params.strategyId] || createDefaultPerformanceRecord(params.strategyId);
  perf.executions += 1;
  perf.queryCursor += 1;
  perf.queriesExecuted += params.queriesExecuted;
  perf.sourcesFound += params.sourcesFound;
  perf.verifiedContactsOrPortfolios += params.verifiedCount;
  perf.qualifiedSaved += params.qualifiedSaved;
  perf.duplicatesSkipped += params.duplicatesSkipped;
  if (params.failed) perf.failures += 1;
  if (params.emailsSent) perf.emailsSent += params.emailsSent;
  if (params.repliesReceived) perf.repliesReceived += params.repliesReceived;
  perf.lastExecutedAt = new Date().toISOString();
  if (params.lastQueryUsed) perf.lastQueryUsed = params.lastQueryUsed.slice(0, 240);
  perf.lastError = params.failed ? (params.lastError || 'Execution failed').slice(0, 260) : '';
  state.strategies[params.strategyId] = perf;
  saveAutomationDiskState(state);
}

export function getAutomationStateFilePath(): string {
  return STATE_FILE_PATH;
}
