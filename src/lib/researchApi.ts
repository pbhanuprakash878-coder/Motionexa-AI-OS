import {
  AgentApiError,
  commitClientMutations,
  getBearerHeaders,
  getReplayProtectedHeaders,
  type AgentErrorDiagnostic,
  type ClientMutation,
} from './agentApi';
import type { ResearchJobRecord, SearchProviderId } from '../types/os';

export interface SearchProviderStatusItem {
  id: SearchProviderId;
  name: string;
  status: 'CONNECTED' | 'AVAILABLE_FALLBACK' | 'DISCONNECTED' | 'QUOTA_EXHAUSTED';
  costLabel: string;
  requiresCreditCard: boolean;
  tierInfo: string;
  details: string;
  termsNotice: string;
  requestsToday: number;
  lastError: string;
  cooldownUntil: string;
  requiredEnvVars: string[];
}

export interface ZeroBudgetResearchStatus {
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
  providers: SearchProviderStatusItem[];
}

export interface ClientDiscoveryRunResponse {
  requestId: string;
  jobId: string;
  jobType: 'client_discovery';
  providerUsed: SearchProviderId;
  cacheHit: boolean;
  cachedQueriesCount: number;
  liveQueriesCount: number;
  modelUsed: string;
  queriesExecuted: string[];
  executiveSummary: string;
  prospectsFoundCount: number;
  sourcesCollectedCount: number;
  duplicatesSkippedCount: number;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  persistenceMode: 'server' | 'client_sdk_commit';
}

export interface EditorRecruitmentRunResponse {
  requestId: string;
  jobId: string;
  jobType: 'editor_recruitment';
  providerUsed: SearchProviderId;
  cacheHit: boolean;
  cachedQueriesCount: number;
  liveQueriesCount: number;
  modelUsed: string;
  queriesExecuted: string[];
  comparisonReport: string;
  candidatesFoundCount: number;
  sourcesCollectedCount: number;
  duplicatesSkippedCount: number;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  persistenceMode: 'server' | 'client_sdk_commit';
}

export async function fetchResearchQuotaStatus(): Promise<ZeroBudgetResearchStatus> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/research/providers', { headers });
  const data = (await res.json().catch(() => ({}))) as Partial<ZeroBudgetResearchStatus> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to check zero-budget search providers (HTTP ${res.status}).`);
  }
  return {
    zeroBudgetMode: data.zeroBudgetMode !== false,
    targetSpend: data.targetSpend || '₹0',
    researchPaused: Boolean(data.researchPaused),
    manualPaused: Boolean(data.manualPaused),
    pauseReason: data.pauseReason || '',
    dailyConservationLimit: data.dailyConservationLimit || {
      utcDay: '',
      usedToday: 0,
      maxPerDay: 15,
      remainingToday: 15,
      maxRunsPerMinute: 3,
    },
    cacheStats: data.cacheStats || { entriesCount: 0, hitsSaved: 0, ttlHours: 24 },
    geminiAnalysis: data.geminiAnalysis || {
      requestsToday: 0,
      exhausted: false,
      cooldownUntil: '',
      lastError: '',
    },
    providers: Array.isArray(data.providers) ? data.providers : [],
  };
}

export async function controlZeroBudgetResearchApi(
  action: 'pause' | 'resume' | 'clear_cache',
  reason?: string
): Promise<ZeroBudgetResearchStatus> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/research/control', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, reason }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<ZeroBudgetResearchStatus> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to update research control (HTTP ${res.status}).`);
  }
  return {
    zeroBudgetMode: data.zeroBudgetMode !== false,
    targetSpend: data.targetSpend || '₹0',
    researchPaused: Boolean(data.researchPaused),
    manualPaused: Boolean(data.manualPaused),
    pauseReason: data.pauseReason || '',
    dailyConservationLimit: data.dailyConservationLimit || {
      utcDay: '',
      usedToday: 0,
      maxPerDay: 15,
      remainingToday: 15,
      maxRunsPerMinute: 3,
    },
    cacheStats: data.cacheStats || { entriesCount: 0, hitsSaved: 0, ttlHours: 24 },
    geminiAnalysis: data.geminiAnalysis || {
      requestsToday: 0,
      exhausted: false,
      cooldownUntil: '',
      lastError: '',
    },
    providers: Array.isArray(data.providers) ? data.providers : [],
  };
}

export async function syncScheduledResearchJobsApi(
  jobs: ResearchJobRecord[]
): Promise<{ dueJobIds: string[]; dueCount: number }> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/research/jobs/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jobs: jobs.map((j) => ({
        id: j.id,
        jobType: j.jobType,
        title: j.title,
        scheduleCadence: j.scheduleCadence,
        status: j.status,
        nextRunAt: j.nextRunAt,
        lastRunAt: j.lastRunAt,
      })),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    dueJobIds?: string[];
    dueCount?: number;
  };
  if (!res.ok) {
    return { dueJobIds: [], dueCount: 0 };
  }
  return {
    dueJobIds: Array.isArray(data.dueJobIds) ? data.dueJobIds : [],
    dueCount: Number(data.dueCount || 0),
  };
}

export async function runClientDiscoveryApi(params: {
  industry: string;
  country: string;
  quantity: number;
  nicheNotes?: string;
  preferredProvider?: SearchProviderId | 'auto';
  allowFirecrawlKeylessFallback?: boolean;
  existingJobId?: string;
  jobTitle?: string;
  existingDomains?: string[];
  existingBrandNames?: string[];
}): Promise<ClientDiscoveryRunResponse> {
  const headers = await getReplayProtectedHeaders();
  const res = await fetch('/api/research/client-discovery/run', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new AgentApiError(
      String(data.error || `Client discovery failed (HTTP ${res.status}).`),
      data.diagnostic as AgentErrorDiagnostic | undefined
    );
  }

  const mutations = Array.isArray(data.clientMutations)
    ? (data.clientMutations as ClientMutation[])
    : [];
  if (mutations.length > 0) {
    await commitClientMutations(mutations, {
      requestId: String(data.requestId || ''),
      detectedRole: 'ceo',
      agentSlug: 'client_acquisition',
      agentName: 'AI Client Acquisition Agent',
    });
  }

  return data as unknown as ClientDiscoveryRunResponse;
}

export async function runEditorRecruitmentApi(params: {
  requiredSkills: string;
  budgetRange: string;
  experienceLevel: string;
  availabilityRequirement: string;
  quantity: number;
  country?: string;
  preferredProvider?: SearchProviderId | 'auto';
  allowFirecrawlKeylessFallback?: boolean;
  existingJobId?: string;
  jobTitle?: string;
  existingPortfolioKeys?: string[];
  existingNames?: string[];
}): Promise<EditorRecruitmentRunResponse> {
  const headers = await getReplayProtectedHeaders();
  const res = await fetch('/api/research/editor-recruitment/run', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new AgentApiError(
      String(data.error || `Editor recruitment search failed (HTTP ${res.status}).`),
      data.diagnostic as AgentErrorDiagnostic | undefined
    );
  }

  const mutations = Array.isArray(data.clientMutations)
    ? (data.clientMutations as ClientMutation[])
    : [];
  if (mutations.length > 0) {
    await commitClientMutations(mutations, {
      requestId: String(data.requestId || ''),
      detectedRole: 'ceo',
      agentSlug: 'editor_recruitment',
      agentName: 'AI Editor Recruitment Agent',
    });
  }

  return data as unknown as EditorRecruitmentRunResponse;
}
