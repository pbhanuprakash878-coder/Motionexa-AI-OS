import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ZERO_BUDGET_DAILY_RUN_LIMIT } from '../config.ts';

export type TrackedProviderKey =
  | 'tavily_free'
  | 'firecrawl_keyless'
  | 'public_open_index'
  | 'gemini_google_search'
  | 'gemini_analysis';

export type CachedProviderId =
  | 'tavily_free'
  | 'firecrawl_keyless'
  | 'public_open_index'
  | 'gemini_google_search';

export interface CachedSearchItem {
  sourceUrl: string;
  domain: string;
  title: string;
  snippet: string;
  publishedDate: string;
  provider: CachedProviderId;
  queryUsed: string;
  fetchedAt: string;
}

export interface SearchCacheEntry {
  cacheKey: string;
  normalizedQuery: string;
  provider: CachedProviderId;
  results: CachedSearchItem[];
  groundedNotes?: string;
  cachedAtMs: number;
  expiresAtMs: number;
}

interface ProviderQuotaRuntime {
  requestsToday: number;
  exhaustedUntilMs: number;
  lastError: string;
  lastRequestAt: string;
}

interface DiskCachePayload {
  version: 1;
  entries: SearchCacheEntry[];
}

export const SEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const MAX_CACHE_ENTRIES = 150;
export const QUOTA_COOLDOWN_MS = 30 * 60 * 1000; // 30 min pause on 429/exhaustion
export const USER_BURST_WINDOW_MS = 60_000;
export const USER_MAX_LIVE_RUNS_PER_MINUTE = 3;

const DISK_CACHE_PATH = path.join(os.tmpdir(), 'motionexa-zero-budget-search-cache.json');

const searchCache = new Map<string, SearchCacheEntry>();
const userBurstMap = new Map<string, number[]>();

let cacheHitsSaved = 0;
let currentUtcDay = getUtcDayKey();
let dailyLiveRunsUsed = 0;
let manualPauseActive = false;
let manualPauseReason = '';

const providerState: Record<TrackedProviderKey, ProviderQuotaRuntime> = {
  tavily_free: { requestsToday: 0, exhaustedUntilMs: 0, lastError: '', lastRequestAt: '' },
  firecrawl_keyless: { requestsToday: 0, exhaustedUntilMs: 0, lastError: '', lastRequestAt: '' },
  public_open_index: { requestsToday: 0, exhaustedUntilMs: 0, lastError: '', lastRequestAt: '' },
  gemini_google_search: { requestsToday: 0, exhaustedUntilMs: 0, lastError: '', lastRequestAt: '' },
  gemini_analysis: { requestsToday: 0, exhaustedUntilMs: 0, lastError: '', lastRequestAt: '' },
};

function getUtcDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function rolloverDayIfNeeded(): void {
  const today = getUtcDayKey();
  if (today !== currentUtcDay) {
    currentUtcDay = today;
    dailyLiveRunsUsed = 0;
    for (const key of Object.keys(providerState) as TrackedProviderKey[]) {
      providerState[key].requestsToday = 0;
      if (providerState[key].exhaustedUntilMs <= Date.now()) {
        providerState[key].exhaustedUntilMs = 0;
        providerState[key].lastError = '';
      }
    }
  }
}

function hydrateCacheFromDisk(): void {
  try {
    if (!fs.existsSync(DISK_CACHE_PATH)) return;
    const raw = fs.readFileSync(DISK_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DiskCachePayload>;
    if (!Array.isArray(parsed.entries)) return;
    const now = Date.now();
    for (const entry of parsed.entries) {
      if (
        entry &&
        typeof entry.cacheKey === 'string' &&
        Array.isArray(entry.results) &&
        typeof entry.expiresAtMs === 'number' &&
        entry.expiresAtMs > now
      ) {
        searchCache.set(entry.cacheKey, entry);
      }
    }
  } catch {
    // Corrupt or unavailable temp cache is safely ignored
  }
}

function persistCacheToDisk(): void {
  try {
    const now = Date.now();
    const validEntries: SearchCacheEntry[] = [];
    for (const [key, entry] of searchCache.entries()) {
      if (entry.expiresAtMs > now) {
        validEntries.push(entry);
      } else {
        searchCache.delete(key);
      }
    }
    const payload: DiskCachePayload = {
      version: 1,
      entries: validEntries.slice(-MAX_CACHE_ENTRIES),
    };
    fs.writeFileSync(DISK_CACHE_PATH, JSON.stringify(payload), 'utf8');
  } catch {
    // Non-fatal in restricted environments
  }
}

hydrateCacheFromDisk();

export function normalizeCacheQuery(query: string): string {
  return query
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 260);
}

export function buildSearchCacheKey(scope: string, query: string): string {
  return `${scope}::${normalizeCacheQuery(query)}`;
}

export function getCachedQueryResult(
  scope: string,
  query: string
): SearchCacheEntry | null {
  const key = buildSearchCacheKey(scope, query);
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (entry.expiresAtMs <= Date.now()) {
    searchCache.delete(key);
    return null;
  }
  cacheHitsSaved += 1;
  return entry;
}

export function setCachedQueryResult(params: {
  scope: string;
  query: string;
  provider: CachedProviderId;
  results: CachedSearchItem[];
  groundedNotes?: string;
}): void {
  if (!params.results.length) return;
  const now = Date.now();
  const normalizedQuery = normalizeCacheQuery(params.query);
  const cacheKey = buildSearchCacheKey(params.scope, params.query);

  if (searchCache.size >= MAX_CACHE_ENTRIES && !searchCache.has(cacheKey)) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }

  searchCache.set(cacheKey, {
    cacheKey,
    normalizedQuery,
    provider: params.provider,
    results: params.results,
    groundedNotes: params.groundedNotes,
    cachedAtMs: now,
    expiresAtMs: now + SEARCH_CACHE_TTL_MS,
  });

  persistCacheToDisk();
}

export function clearSearchCache(): void {
  searchCache.clear();
  try {
    if (fs.existsSync(DISK_CACHE_PATH)) {
      fs.unlinkSync(DISK_CACHE_PATH);
    }
  } catch {
    // Ignore
  }
}

export function isProviderQuotaExhausted(provider: TrackedProviderKey): boolean {
  rolloverDayIfNeeded();
  const st = providerState[provider];
  if (st.exhaustedUntilMs > Date.now()) {
    return true;
  }
  if (st.exhaustedUntilMs > 0) {
    st.exhaustedUntilMs = 0;
  }
  return false;
}

export function getProviderRuntimeState(provider: TrackedProviderKey): {
  requestsToday: number;
  exhausted: boolean;
  cooldownUntil: string;
  lastError: string;
} {
  rolloverDayIfNeeded();
  const st = providerState[provider];
  const exhausted = st.exhaustedUntilMs > Date.now();
  return {
    requestsToday: st.requestsToday,
    exhausted,
    cooldownUntil: exhausted ? new Date(st.exhaustedUntilMs).toISOString() : '',
    lastError: st.lastError,
  };
}

export function recordProviderRequest(provider: TrackedProviderKey, count = 1): void {
  rolloverDayIfNeeded();
  const st = providerState[provider];
  st.requestsToday += Math.max(1, count);
  st.lastRequestAt = new Date().toISOString();
  st.lastError = '';
}

export function markProviderQuotaExhausted(
  provider: TrackedProviderKey,
  errorMessage: string,
  cooldownMs = QUOTA_COOLDOWN_MS
): void {
  rolloverDayIfNeeded();
  const st = providerState[provider];
  st.exhaustedUntilMs = Date.now() + cooldownMs;
  st.lastError = errorMessage.slice(0, 280);
}

export function setManualResearchPause(paused: boolean, reason?: string): void {
  manualPauseActive = paused;
  manualPauseReason = paused
    ? (reason || 'Paused manually by CEO to conserve free-tier ₹0 quotas.').slice(0, 240)
    : '';
  if (!paused) {
    // Resuming also clears provider cooldowns so the CEO can explicitly retry
    for (const key of Object.keys(providerState) as TrackedProviderKey[]) {
      providerState[key].exhaustedUntilMs = 0;
      providerState[key].lastError = '';
    }
  }
}

export function getZeroBudgetRuntimeOverview() {
  rolloverDayIfNeeded();
  const now = Date.now();
  let activeCacheEntries = 0;
  for (const [k, v] of searchCache.entries()) {
    if (v.expiresAtMs > now) activeCacheEntries += 1;
    else searchCache.delete(k);
  }

  return {
    utcDay: currentUtcDay,
    dailyLiveRunsUsed,
    dailyLiveRunsMax: ZERO_BUDGET_DAILY_RUN_LIMIT,
    dailyLiveRunsRemaining: Math.max(0, ZERO_BUDGET_DAILY_RUN_LIMIT - dailyLiveRunsUsed),
    maxRunsPerMinute: USER_MAX_LIVE_RUNS_PER_MINUTE,
    manualPauseActive,
    manualPauseReason,
    cacheStats: {
      entriesCount: activeCacheEntries,
      hitsSaved: cacheHitsSaved,
      ttlHours: Math.round(SEARCH_CACHE_TTL_MS / (60 * 60 * 1000)),
    },
    geminiAnalysis: getProviderRuntimeState('gemini_analysis'),
  };
}

/**
 * Enforces manual pause, daily ₹0 conservation limit, and per-minute burst rate limit
 * BEFORE executing a live (uncached) search request.
 */
export function assertLiveResearchPermitted(uid: string): void {
  rolloverDayIfNeeded();

  if (manualPauseActive) {
    throw new Error(
      `Zero-Budget Research is PAUSED (${manualPauseReason || 'Paused by CEO'}). Click "Resume Research" in the Zero-Budget Quota Monitor to continue at ₹0 cost.`
    );
  }

  if (dailyLiveRunsUsed >= ZERO_BUDGET_DAILY_RUN_LIMIT) {
    throw new Error(
      `Daily zero-budget conservation cap reached (${dailyLiveRunsUsed}/${ZERO_BUDGET_DAILY_RUN_LIMIT} live searches used today UTC). Research is paused automatically to protect your free quotas — cached searches remain available, or wait until UTC midnight reset (₹0 spend).`
    );
  }

  const now = Date.now();
  const recent = (userBurstMap.get(uid) || []).filter((ts) => now - ts < USER_BURST_WINDOW_MS);
  if (recent.length >= USER_MAX_LIVE_RUNS_PER_MINUTE) {
    throw new Error(
      `Zero-budget rate limit reached (${USER_MAX_LIVE_RUNS_PER_MINUTE} live searches per minute). Please wait 60 seconds before launching another live search.`
    );
  }

  recent.push(now);
  userBurstMap.set(uid, recent);
  dailyLiveRunsUsed += 1;
}
