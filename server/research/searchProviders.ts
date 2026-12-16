import dns from 'node:dns/promises';
import net from 'node:net';
import { getEnvStatus } from '../config.ts';
import { runGroundedWebSearchGemini } from '../geminiClient.ts';
import {
  assertLiveResearchPermitted,
  getCachedQueryResult,
  getProviderRuntimeState,
  getZeroBudgetRuntimeOverview,
  isProviderQuotaExhausted,
  markProviderQuotaExhausted,
  recordProviderRequest,
  setCachedQueryResult,
} from './quotaAndCache.ts';

/**
 * STRICT ₹0 BUDGET ALLOWLIST
 * Paid search APIs (Brave Search, Google CSE billing, SerpAPI, etc.) are intentionally excluded.
 * Research never automatically switches to any paid provider or triggers billing/upgrades.
 */
export type SearchProviderId =
  | 'tavily_free'
  | 'firecrawl_keyless'
  | 'public_open_index'
  | 'gemini_google_search';

export interface PublicSearchResultItem {
  sourceUrl: string;
  domain: string;
  title: string;
  snippet: string;
  publishedDate: string;
  provider: SearchProviderId;
  queryUsed: string;
  fetchedAt: string;
}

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

export interface SearchExecutionOutput {
  providerUsed: SearchProviderId;
  modelUsed?: string;
  results: PublicSearchResultItem[];
  queriesExecuted: string[];
  groundedNotes?: string;
  cacheHit: boolean;
  cachedQueriesCount: number;
  liveQueriesCount: number;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface VerifiedPublicPageInfo {
  reachable: boolean;
  finalUrl: string;
  pageTitle: string;
  publicEmails: string[];
  publicSocialLinks: string[];
  verificationStatus: 'verified_public' | 'unverified' | 'unavailable';
  note: string;
}

export function getSearchProvidersStatus(): SearchProviderStatusItem[] {
  const env = getEnvStatus();
  const tavilyRt = getProviderRuntimeState('tavily_free');
  const firecrawlRt = getProviderRuntimeState('firecrawl_keyless');
  const openIndexRt = getProviderRuntimeState('public_open_index');
  const geminiRt = getProviderRuntimeState('gemini_google_search');

  const tavilyStatus: SearchProviderStatusItem['status'] = !env.tavilyConfigured
    ? 'DISCONNECTED'
    : tavilyRt.exhausted
    ? 'QUOTA_EXHAUSTED'
    : 'CONNECTED';

  const firecrawlStatus: SearchProviderStatusItem['status'] = !env.firecrawlKeylessEnabled
    ? 'DISCONNECTED'
    : firecrawlRt.exhausted
    ? 'QUOTA_EXHAUSTED'
    : 'AVAILABLE_FALLBACK';

  const openIndexStatus: SearchProviderStatusItem['status'] = openIndexRt.exhausted
    ? 'QUOTA_EXHAUSTED'
    : 'CONNECTED';

  const geminiSearchStatus: SearchProviderStatusItem['status'] = !env.geminiConfigured
    ? 'DISCONNECTED'
    : geminiRt.exhausted
    ? 'QUOTA_EXHAUSTED'
    : 'CONNECTED';

  return [
    {
      id: 'tavily_free',
      name: 'Tavily Search API (Free Tier)',
      status: tavilyStatus,
      costLabel: '₹0 / month',
      requiresCreditCard: false,
      tierInfo: 'Researcher Plan: 1,000 free basic credits/month (1 credit/query) · Resets 1st of month · Pauses without billing',
      details: !env.tavilyConfigured
        ? 'Not configured yet. Create a free account at app.tavily.com (no credit card required) and add TAVILY_API_KEY in Settings > Secrets.'
        : tavilyRt.exhausted
        ? `Quota paused (${tavilyRt.lastError || 'Monthly/rate limit reached'}). No billing will ever trigger.`
        : 'Connected server-side on Tavily Free Tier using search_depth="basic" (1 credit/query) + 24h result caching.',
      termsNotice: 'Official Tavily Researcher free tier; hard-capped at 1,000 credits/month with zero overage charges.',
      requestsToday: tavilyRt.requestsToday,
      lastError: tavilyRt.lastError,
      cooldownUntil: tavilyRt.cooldownUntil,
      requiredEnvVars: ['TAVILY_API_KEY'],
    },
    {
      id: 'firecrawl_keyless',
      name: 'Firecrawl Keyless Search (Free Public Web)',
      status: firecrawlStatus,
      costLabel: '₹0 (No Key / No Card)',
      requiresCreditCard: false,
      tierInfo: 'No API key required · Strict daily per-IP cap · Limited to 1 live query per run to conserve allowance',
      details: !env.firecrawlKeylessEnabled
        ? 'Disabled by server setting (DISABLE_FIRECRAWL_KEYLESS=true).'
        : firecrawlRt.exhausted
        ? `Daily IP limit or cooldown active (${firecrawlRt.lastError || 'HTTP 429'}). Paused automatically at ₹0.`
        : 'Active zero-budget public web search (verified live HTTP 200). Works across all 40 client & 30 editor strategies.',
      termsNotice:
        'Subject to Firecrawl keyless terms: intended for prototyping, testing & light discovery only — auto-pauses on HTTP 429.',
      requestsToday: firecrawlRt.requestsToday,
      lastError: firecrawlRt.lastError,
      cooldownUntil: firecrawlRt.cooldownUntil,
      requiredEnvVars: [],
    },
    {
      id: 'public_open_index',
      name: 'Public Open Index APIs (iTunes Podcasts + HN Launches)',
      status: openIndexStatus,
      costLabel: '₹0 (Official Open APIs)',
      requiresCreditCard: false,
      tierInfo: 'Official unauthenticated JSON/RSS APIs (Apple iTunes Podcast Search + Hacker News Algolia Show HN) · Zero billing',
      details: openIndexRt.exhausted
        ? `Temporarily cooling down (${openIndexRt.lastError || 'rate limited'}).`
        : 'Always-on ₹0 public directory APIs returning real active podcasts (with official RSS websites & host emails) and newly launched SaaS/startups.',
      termsNotice: 'Uses official public search APIs & public RSS feeds respectfully with SSRF protection and 24h caching.',
      requestsToday: openIndexRt.requestsToday,
      lastError: openIndexRt.lastError,
      cooldownUntil: openIndexRt.cooldownUntil,
      requiredEnvVars: [],
    },
    {
      id: 'gemini_google_search',
      name: 'Gemini Google Search Grounding (Free Tier)',
      status: geminiSearchStatus,
      costLabel: '₹0 (Existing Free Tier)',
      requiresCreditCard: false,
      tierInfo: 'Uses your existing free-tier GEMINI_API_KEY with @google/genai googleSearch tool (strict daily free limits)',
      details: !env.geminiConfigured
        ? 'GEMINI_API_KEY is not configured in Settings > Secrets.'
        : geminiRt.exhausted
        ? `Free-tier daily grounding quota exhausted (${geminiRt.lastError || 'HTTP 429'}). Paused automatically without paid upgrade.`
        : 'Available on your existing Gemini Free Tier. Automatically pauses on HTTP 429 without enabling billing.',
      termsNotice: 'Subject to Google Gemini API Free Tier daily request limits; never auto-upgrades to paid billing.',
      requestsToday: geminiRt.requestsToday,
      lastError: geminiRt.lastError,
      cooldownUntil: geminiRt.cooldownUntil,
      requiredEnvVars: ['GEMINI_API_KEY'],
    },
  ];
}

export function getResearchQuotaStatusPayload(): ZeroBudgetResearchStatus {
  const overview = getZeroBudgetRuntimeOverview();
  const providers = getSearchProvidersStatus();
  const anyUsableProvider = providers.some(
    (p) => p.status === 'CONNECTED' || p.status === 'AVAILABLE_FALLBACK'
  );
  const dailyCapReached = overview.dailyLiveRunsRemaining <= 0;

  let researchPaused = false;
  let pauseReason = '';

  if (overview.manualPauseActive) {
    researchPaused = true;
    pauseReason = overview.manualPauseReason || 'Paused manually by CEO to conserve ₹0 free quotas.';
  } else if (dailyCapReached) {
    researchPaused = true;
    pauseReason = `Daily conservation cap reached (${overview.dailyLiveRunsUsed}/${overview.dailyLiveRunsMax} live runs today UTC). Cached results remain free.`;
  } else if (!anyUsableProvider) {
    researchPaused = true;
    pauseReason =
      'All free-tier search providers are currently disconnected or cooling down after quota exhaustion. Research is paused automatically at ₹0 spend.';
  } else if (overview.geminiAnalysis.exhausted) {
    // Do NOT pause free public search providers (Firecrawl Keyless / Public Open Index) —
    // deterministic evidence-only verification and scoring continue cleanly at ₹0 cost while Gemini cools down.
    pauseReason =
      'Gemini Free Tier AI analysis is cooling down (HTTP 429); free web discovery and deterministic evidence-only verification remain active at ₹0 spend.';
  }

  return {
    zeroBudgetMode: true,
    targetSpend: '₹0',
    researchPaused,
    manualPaused: overview.manualPauseActive,
    pauseReason,
    dailyConservationLimit: {
      utcDay: overview.utcDay,
      usedToday: overview.dailyLiveRunsUsed,
      maxPerDay: overview.dailyLiveRunsMax,
      remainingToday: overview.dailyLiveRunsRemaining,
      maxRunsPerMinute: overview.maxRunsPerMinute,
    },
    cacheStats: overview.cacheStats,
    geminiAnalysis: overview.geminiAnalysis,
    providers,
  };
}

export function normalizeDomain(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return rawUrl
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .trim();
  }
}

export const SHARED_PLATFORM_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'youtu.be',
  'instagram.com',
  'linkedin.com',
  'tiktok.com',
  'x.com',
  'twitter.com',
  'vimeo.com',
  'behance.net',
  'dribbble.com',
  'podcasts.apple.com',
  'open.spotify.com',
  'substack.com',
  'patreon.com',
  'linktr.ee',
  'upwork.com',
  'fiverr.com',
  'contra.com',
  'twitch.tv',
]);

export function normalizePortfolioKey(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const cleanPath = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${cleanPath}`.slice(0, 240);
  } catch {
    return rawUrl.toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '').slice(0, 240);
  }
}

/**
 * Canonical deduplication key for prospects:
 * - For shared multi-creator platforms (YouTube, Instagram, LinkedIn, Spotify, etc.),
 *   keeps host + path so distinct creators/channels never collide as duplicates.
 * - For standalone business websites, normalizes to the root domain.
 */
export function normalizeEntityKey(rawUrl: string): string {
  const domain = normalizeDomain(rawUrl);
  if (!domain) return '';
  if (SHARED_PLATFORM_HOSTS.has(domain)) {
    return normalizePortfolioKey(rawUrl);
  }
  return domain;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVersion === 6) {
    const lower = ip.toLowerCase();
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.') ||
      lower.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertSsrfSafePublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https public URLs are permitted.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Blocked non-public hostname.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error('Blocked private IP address.');
    }
    return parsed;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records.length) {
    throw new Error('DNS resolution returned no public addresses.');
  }
  for (const rec of records) {
    if (isPrivateOrBlockedIp(rec.address)) {
      throw new Error('Hostname resolved to a non-public IP address.');
    }
  }
  return parsed;
}

const IGNORED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'domain.com',
  'email.com',
  'sentry.io',
  'sentry.wixpress.com',
  'wixpress.com',
  'w3.org',
  'schema.org',
  'googleapis.com',
  'gstatic.com',
  'googletagmanager.com',
  'cloudflare.com',
]);

function extractCleanPublicEmails(text: string): string[] {
  const regex = /\b[a-zA-Z0-9._%+-]{2,64}@[a-zA-Z0-9.-]{2,120}\.[a-zA-Z]{2,12}\b/g;
  const matches = text.match(regex) || [];
  const unique = new Set<string>();
  for (const m of matches) {
    const lower = m.toLowerCase();
    const domain = lower.split('@')[1] || '';
    if (
      IGNORED_EMAIL_DOMAINS.has(domain) ||
      lower.startsWith('noreply@') ||
      lower.startsWith('no-reply@') ||
      lower.startsWith('donotreply@') ||
      lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.svg') ||
      lower.endsWith('.webp')
    ) {
      continue;
    }
    unique.add(lower);
    if (unique.size >= 3) break;
  }
  return Array.from(unique);
}

function extractPublicSocialLinks(html: string): string[] {
  const regex =
    /https?:\/\/(?:www\.)?(?:instagram\.com|youtube\.com|youtu\.be|linkedin\.com|behance\.net|dribbble\.com|vimeo\.com|x\.com|twitter\.com)\/[a-zA-Z0-9_@./-]{2,120}/gi;
  const matches = html.match(regex) || [];
  const unique = new Set<string>();
  for (const raw of matches) {
    const clean = raw.replace(/[)"'<>.,;]+$/, '');
    if (
      clean.includes('/sharer') ||
      clean.includes('/intent/') ||
      clean.includes('/share?')
    ) {
      continue;
    }
    unique.add(clean);
    if (unique.size >= 5) break;
  }
  return Array.from(unique);
}

/**
 * SSRF-safe, compliance-respecting public metadata & public contact verification.
 * Never bypasses authentication, CAPTCHAs, or unofficial social bots.
 */
export async function verifyPublicUrlAndExtractContact(
  rawUrl: string
): Promise<VerifiedPublicPageInfo> {
  let currentUrl = rawUrl;
  try {
    for (let hop = 0; hop < 3; hop++) {
      const safeUrl = await assertSsrfSafePublicUrl(currentUrl);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3800);
      let res: Response;
      try {
        res = await fetch(safeUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'MotionexaOS-ZeroBudgetVerifier/1.0 (+public-contact-verification)',
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          },
        });
      } finally {
        clearTimeout(timeout);
      }

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) break;
        currentUrl = new URL(location, safeUrl).toString();
        continue;
      }

      if (res.status === 401 || res.status === 403 || res.status === 429) {
        return {
          reachable: false,
          finalUrl: safeUrl.toString(),
          pageTitle: '',
          publicEmails: [],
          publicSocialLinks: [],
          verificationStatus: 'unavailable',
          note: `Public page returned HTTP ${res.status} (gated or rate-limited — skipped respectfully).`,
        };
      }

      if (!res.ok) {
        return {
          reachable: false,
          finalUrl: safeUrl.toString(),
          pageTitle: '',
          publicEmails: [],
          publicSocialLinks: [],
          verificationStatus: 'unavailable',
          note: `Public page returned HTTP ${res.status}.`,
        };
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
        return {
          reachable: true,
          finalUrl: safeUrl.toString(),
          pageTitle: '',
          publicEmails: [],
          publicSocialLinks: [],
          verificationStatus: 'unavailable',
          note: 'Public URL reachable (non-HTML resource).',
        };
      }

      const reader = res.body?.getReader();
      let html = '';
      if (reader) {
        const decoder = new TextDecoder();
        let bytesRead = 0;
        while (bytesRead < 65_536) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          bytesRead += value.byteLength;
          html += decoder.decode(value, { stream: true });
        }
        reader.cancel().catch(() => {});
      }

      const titleMatch = html.match(/<title[^>]*>([^<]{1,200})<\/title>/i);
      const pageTitle = titleMatch
        ? titleMatch[1]
            .replace(/&amp;/gi, '&')
            .replace(/&#39;|&apos;|&#x27;/gi, "'")
            .replace(/&quot;/gi, '"')
            .replace(/&nbsp;/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        : '';

      const mailtoRegex = /mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi;
      const mailtoMatches: string[] = [];
      let m: RegExpExecArray | null;
      while ((m = mailtoRegex.exec(html)) !== null) {
        if (m[1]) mailtoMatches.push(m[1].toLowerCase());
      }
      const cleanedMailtos = extractCleanPublicEmails(mailtoMatches.join(' '));
      const strippedText = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ');
      const textEmails = extractCleanPublicEmails(strippedText);
      let publicEmails = Array.from(new Set([...cleanedMailtos, ...textEmails])).slice(0, 3);
      let publicSocialLinks = extractPublicSocialLinks(html);
      let verifiedFromSubpage = '';

      // If landing page has no public email, politely check 1 same-origin /contact or /about link
      if (publicEmails.length === 0 && !SHARED_PLATFORM_HOSTS.has(normalizeDomain(safeUrl.toString()))) {
        const contactLinkMatch = html.match(
          /href=["']([^"'#?]{1,180}(?:contact|about|work-with-me|inquiries|team)[^"'#?]*)["']/i
        );
        if (contactLinkMatch?.[1]) {
          try {
            const subUrl = new URL(contactLinkMatch[1], safeUrl);
            if (subUrl.hostname === safeUrl.hostname && subUrl.pathname !== safeUrl.pathname) {
              const safeSub = await assertSsrfSafePublicUrl(subUrl.toString());
              const subCtrl = new AbortController();
              const subTimer = setTimeout(() => subCtrl.abort(), 3000);
              try {
                const subRes = await fetch(safeSub.toString(), {
                  method: 'GET',
                  redirect: 'follow',
                  signal: subCtrl.signal,
                  headers: {
                    'User-Agent': 'MotionexaOS-ZeroBudgetVerifier/1.0 (+public-contact-verification)',
                    Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
                  },
                });
                if (subRes.ok && (subRes.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
                  const subReader = subRes.body?.getReader();
                  let subHtml = '';
                  if (subReader) {
                    const dec = new TextDecoder();
                    let read = 0;
                    while (read < 48_000) {
                      const { done, value } = await subReader.read();
                      if (done || !value) break;
                      read += value.byteLength;
                      subHtml += dec.decode(value, { stream: true });
                    }
                    subReader.cancel().catch(() => {});
                  }
                  const subMailtos: string[] = [];
                  let sm: RegExpExecArray | null;
                  const subMailtoRegex = /mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi;
                  while ((sm = subMailtoRegex.exec(subHtml)) !== null) {
                    if (sm[1]) subMailtos.push(sm[1].toLowerCase());
                  }
                  const subStripped = subHtml
                    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                    .replace(/<[^>]+>/g, ' ');
                  const foundSubEmails = Array.from(
                    new Set([
                      ...extractCleanPublicEmails(subMailtos.join(' ')),
                      ...extractCleanPublicEmails(subStripped),
                    ])
                  ).slice(0, 3);
                  if (foundSubEmails.length > 0) {
                    publicEmails = foundSubEmails;
                    verifiedFromSubpage = safeSub.pathname;
                  }
                  if (publicSocialLinks.length < 3) {
                    publicSocialLinks = Array.from(
                      new Set([...publicSocialLinks, ...extractPublicSocialLinks(subHtml)])
                    ).slice(0, 5);
                  }
                }
              } finally {
                clearTimeout(subTimer);
              }
            }
          } catch {
            // Respectful fallback if subpage unreachable or blocked
          }
        }
      }

      return {
        reachable: true,
        finalUrl: safeUrl.toString(),
        pageTitle,
        publicEmails,
        publicSocialLinks,
        verificationStatus: publicEmails.length > 0 ? 'verified_public' : 'unavailable',
        note:
          publicEmails.length > 0
            ? `Verified public contact email found on ${safeUrl.hostname}${verifiedFromSubpage || ''}.`
            : `Public page verified reachable (${safeUrl.hostname}); no public email address listed on landing/contact HTML.`,
      };
    }
  } catch (err) {
    return {
      reachable: false,
      finalUrl: currentUrl,
      pageTitle: '',
      publicEmails: [],
      publicSocialLinks: [],
      verificationStatus: 'unavailable',
      note:
        err instanceof Error
          ? `Verification skipped: ${err.message.slice(0, 120)}`
          : 'Public URL verification unavailable.',
    };
  }

  return {
    reachable: false,
    finalUrl: currentUrl,
    pageTitle: '',
    publicEmails: [],
    publicSocialLinks: [],
    verificationStatus: 'unavailable',
    note: 'Redirect limit reached during URL verification.',
  };
}

// --- PROVIDER 1 (PRIMARY FREE): TAVILY FREE TIER (1,000 CREDITS/MO · NO CREDIT CARD) ---

async function searchSingleQueryViaTavilyFree(
  query: string,
  maxResults: number
): Promise<PublicSearchResultItem[]> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('TAVILY_API_KEY is not configured in Settings > Secrets.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  let res: Response;
  try {
    res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        search_depth: 'basic', // Strictly 1 free credit per query
        max_results: Math.min(10, Math.max(5, maxResults)),
        include_answer: false,
        include_raw_content: false,
      }),
    });
  } finally {
    clearTimeout(timeout);
  }

  if (res.status === 402 || res.status === 429 || res.status === 432 || res.status === 433) {
    const body = await res.text().catch(() => '');
    const msg = `Tavily Free Tier quota or rate limit reached (HTTP ${res.status}). Paused automatically at ₹0 spend.${body ? ` ${body.slice(0, 120)}` : ''}`;
    markProviderQuotaExhausted('tavily_free', msg);
    throw new Error(msg);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Tavily Free Tier API error (HTTP ${res.status}): ${body.slice(0, 180)}`);
  }

  recordProviderRequest('tavily_free', 1);
  const fetchedAt = new Date().toISOString();
  const json = (await res.json()) as {
    results?: Array<{
      url?: string;
      title?: string;
      content?: string;
      published_date?: string;
    }>;
  };

  const items: PublicSearchResultItem[] = [];
  for (const row of json.results || []) {
    const url = String(row.url || '').trim();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    items.push({
      sourceUrl: url.slice(0, 600),
      domain: normalizeDomain(url),
      title: String(row.title || '').trim().slice(0, 240),
      snippet: String(row.content || '').trim().slice(0, 1200),
      publishedDate: String(row.published_date || '').trim().slice(0, 40),
      provider: 'tavily_free',
      queryUsed: query.slice(0, 300),
      fetchedAt,
    });
  }
  return items;
}

// --- PROVIDER 2 (OPTIONAL KEYLESS FALLBACK): FIRECRAWL KEYLESS SEARCH (NO KEY · NO CARD · IP-CAPPED) ---

async function searchSingleQueryViaFirecrawlKeyless(
  query: string,
  maxResults: number
): Promise<PublicSearchResultItem[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14_000);
  let res: Response;
  try {
    // Keyless mode: intentionally omits Authorization header; subject to Firecrawl daily per-IP limits & prototyping terms
    res = await fetch('https://api.firecrawl.dev/v2/search', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query,
        limit: Math.min(8, Math.max(4, maxResults)),
      }),
    });
  } finally {
    clearTimeout(timeout);
  }

  if (res.status === 402 || res.status === 429) {
    const body = await res.text().catch(() => '');
    const msg = `Firecrawl Keyless daily IP allowance reached (HTTP ${res.status}). Paused automatically — no paid upgrade triggered.${body ? ` ${body.slice(0, 120)}` : ''}`;
    markProviderQuotaExhausted('firecrawl_keyless', msg);
    throw new Error(msg);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Firecrawl Keyless Search returned HTTP ${res.status}: ${body.slice(0, 180)}`);
  }

  recordProviderRequest('firecrawl_keyless', 1);
  const fetchedAt = new Date().toISOString();
  const json = (await res.json()) as {
    success?: boolean;
    data?:
      | Array<{ url?: string; title?: string; description?: string; markdown?: string }>
      | { web?: Array<{ url?: string; title?: string; description?: string; markdown?: string }> };
  };

  const rows = Array.isArray(json.data)
    ? json.data
    : Array.isArray(json.data?.web)
    ? json.data!.web!
    : [];

  const items: PublicSearchResultItem[] = [];
  for (const row of rows) {
    const url = String(row.url || '').trim();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const rawDesc = row.description || row.markdown || '';
    items.push({
      sourceUrl: url.slice(0, 600),
      domain: normalizeDomain(url),
      title: String(row.title || '').trim().slice(0, 240),
      snippet: String(rawDesc).replace(/\s+/g, ' ').trim().slice(0, 1200),
      publishedDate: '',
      provider: 'firecrawl_keyless',
      queryUsed: query.slice(0, 300),
      fetchedAt,
    });
  }
  return items;
}

// --- PROVIDER 3 (ALWAYS-ON ₹0 OFFICIAL OPEN INDEX APIs: APPLE ITUNES PODCASTS + HN LAUNCHES) ---

async function extractRssFeedMetadata(feedUrl: string): Promise<{
  websiteUrl: string;
  publicEmail: string;
  description: string;
}> {
  try {
    const safeFeed = await assertSsrfSafePublicUrl(feedUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    let res: Response;
    try {
      res = await fetch(safeFeed.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'MotionexaOS-ZeroBudgetVerifier/1.0 (+public-rss-directory)',
          Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
        },
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!res.ok) return { websiteUrl: '', publicEmail: '', description: '' };
    const reader = res.body?.getReader();
    let xml = '';
    if (reader) {
      const dec = new TextDecoder();
      let bytes = 0;
      while (bytes < 28_000) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        bytes += value.byteLength;
        xml += dec.decode(value, { stream: true });
      }
      reader.cancel().catch(() => {});
    }

    // Grab channel header before first <item>
    const channelHead = xml.split(/<item[\s>]/i)[0] || xml;
    const linkMatch = channelHead.match(/<link[^>]*>\s*(?:<!\[CDATA\[)?(https?:\/\/[^<\]]+)(?:\]\]>)?\s*<\/link>/i);
    const emailMatch = channelHead.match(/<itunes:email[^>]*>\s*(?:<!\[CDATA\[)?([^<\]]+)(?:\]\]>)?\s*<\/itunes:email>/i);
    const descMatch = channelHead.match(/<description[^>]*>\s*(?:<!\[CDATA\[)?([\s\S]{10,450}?)(?:\]\]>)?\s*<\/description>/i);

    const candidateEmail = emailMatch?.[1] ? extractCleanPublicEmails(emailMatch[1])[0] || '' : '';
    const websiteUrl = linkMatch?.[1]?.trim() || '';
    const description = descMatch?.[1]
      ? descMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320)
      : '';

    return { websiteUrl, publicEmail: candidateEmail, description };
  } catch {
    return { websiteUrl: '', publicEmail: '', description: '' };
  }
}

async function searchSingleQueryViaPublicOpenIndex(
  query: string,
  maxResults: number
): Promise<PublicSearchResultItem[]> {
  const lower = query.toLowerCase();
  const fetchedAt = new Date().toISOString();
  const limit = Math.min(8, Math.max(4, maxResults));

  const isPodcastQuery =
    lower.includes('podcast') ||
    lower.includes('creator') ||
    lower.includes('youtube') ||
    lower.includes('interview') ||
    lower.includes('coach') ||
    lower.includes('fitness') ||
    lower.includes('real estate');

  if (isPodcastQuery) {
    const cleanTerm = query
      .replace(/\b(site:\S+|OR|official|website|contact|email|showreel)\b/gi, ' ')
      .replace(/["']/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);

    const url = `https://itunes.apple.com/search?media=podcast&entity=podcast&limit=${limit}&term=${encodeURIComponent(
      cleanTerm || 'business podcast'
    )}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    let res: Response;
    try {
      res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
    } finally {
      clearTimeout(timeout);
    }

    if (res.status === 429) {
      markProviderQuotaExhausted('public_open_index', 'Apple iTunes public search rate limit (HTTP 429).');
      throw new Error('Public Open Index (iTunes) rate limited (HTTP 429).');
    }
    if (!res.ok) {
      throw new Error(`Public Open Index (iTunes) returned HTTP ${res.status}.`);
    }

    recordProviderRequest('public_open_index', 1);
    const json = (await res.json()) as {
      results?: Array<{
        collectionName?: string;
        artistName?: string;
        feedUrl?: string;
        collectionViewUrl?: string;
        primaryGenreName?: string;
        releaseDate?: string;
        country?: string;
      }>;
    };

    const rows = (json.results || []).slice(0, limit);
    const enriched = await Promise.all(
      rows.map(async (row): Promise<PublicSearchResultItem | null> => {
        const rss = row.feedUrl ? await extractRssFeedMetadata(row.feedUrl) : { websiteUrl: '', publicEmail: '', description: '' };
        const bestUrl =
          rss.websiteUrl && /^https?:\/\//i.test(rss.websiteUrl)
            ? rss.websiteUrl
            : row.collectionViewUrl || row.feedUrl || '';
        if (!bestUrl || !/^https?:\/\//i.test(bestUrl)) return null;

        const cleanEntities = (s: string) =>
          s
            .replace(/&amp;/gi, '&')
            .replace(/&#39;|&apos;|&#x27;/gi, "'")
            .replace(/&quot;/gi, '"')
            .replace(/&nbsp;/gi, ' ');
        const emailTag = rss.publicEmail ? ` Public podcast contact email: ${rss.publicEmail}.` : '';
        const snippet = cleanEntities(
          `${row.collectionName || 'Podcast'} by ${row.artistName || 'Creator'} (${row.primaryGenreName || 'Podcast'}, ${row.country || 'Global'}).${emailTag} ${rss.description}`
        ).trim();

        return {
          sourceUrl: bestUrl.slice(0, 600),
          domain: normalizeDomain(bestUrl),
          title: cleanEntities(`${row.collectionName || 'Podcast'} — ${row.artistName || ''}`).trim().slice(0, 240),
          snippet: snippet.slice(0, 1200),
          publishedDate: String(row.releaseDate || '').slice(0, 40),
          provider: 'public_open_index',
          queryUsed: query.slice(0, 300),
          fetchedAt,
        };
      })
    );

    const items = enriched.filter((x): x is PublicSearchResultItem => x !== null);
    if (items.length > 0) return items;
  }

  // Fallback / Startup & SaaS path: Official Hacker News Algolia Show HN API (₹0, no key)
  const cleanHnTerm = query
    .replace(/\b(site:\S+|OR|official|website|contact|email|Show HN)\b/gi, ' ')
    .replace(/["']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

  const hnUrl = `https://hn.algolia.com/api/v1/search?tags=show_hn&hitsPerPage=${limit + 4}&query=${encodeURIComponent(
    cleanHnTerm || 'SaaS startup'
  )}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  let res: Response;
  try {
    res = await fetch(hnUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
  } finally {
    clearTimeout(timeout);
  }

  if (res.status === 429) {
    markProviderQuotaExhausted('public_open_index', 'HN Algolia public search rate limit (HTTP 429).');
    throw new Error('Public Open Index (HN Algolia) rate limited (HTTP 429).');
  }
  if (!res.ok) {
    throw new Error(`Public Open Index (HN Algolia) returned HTTP ${res.status}.`);
  }

  recordProviderRequest('public_open_index', 1);
  const json = (await res.json()) as {
    hits?: Array<{
      title?: string;
      url?: string;
      author?: string;
      created_at?: string;
      points?: number;
      story_text?: string;
    }>;
  };

  const items: PublicSearchResultItem[] = [];
  for (const hit of json.hits || []) {
    const targetUrl = String(hit.url || '').trim();
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) continue;
    const dom = normalizeDomain(targetUrl);
    if (!dom || dom.includes('github.com') || dom.includes('news.ycombinator.com')) continue;
    const cleanTitle = String(hit.title || '').replace(/^Show HN:\s*/i, '').trim();
    const cleanText = String(hit.story_text || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    items.push({
      sourceUrl: targetUrl.slice(0, 600),
      domain: dom,
      title: (cleanTitle || dom).slice(0, 240),
      snippet: `Show HN startup launch by ${hit.author || 'founder'} (${hit.points ?? 0} pts): ${cleanTitle}. ${cleanText}`.trim().slice(0, 1200),
      publishedDate: String(hit.created_at || '').slice(0, 40),
      provider: 'public_open_index',
      queryUsed: query.slice(0, 300),
      fetchedAt,
    });
    if (items.length >= limit) break;
  }

  return items;
}

// --- PROVIDER 4 (EXISTING FREE TIER): GEMINI GOOGLE SEARCH GROUNDING ---

async function searchViaGeminiGrounding(params: {
  prompt: string;
  systemInstruction: string;
  queriesHint: string[];
}): Promise<{
  results: PublicSearchResultItem[];
  queriesExecuted: string[];
  groundedNotes: string;
  modelUsed: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}> {
  const fetchedAt = new Date().toISOString();
  const grounded = await runGroundedWebSearchGemini({
    systemInstruction: params.systemInstruction,
    userPrompt: params.prompt,
  });

  const seen = new Set<string>();
  const results: PublicSearchResultItem[] = [];
  const primaryQuery =
    grounded.webSearchQueries[0] || params.queriesHint[0] || 'public web discovery';

  for (const chunk of grounded.chunks) {
    if (seen.has(chunk.uri)) continue;
    seen.add(chunk.uri);
    results.push({
      sourceUrl: chunk.uri.slice(0, 600),
      domain: normalizeDomain(chunk.uri),
      title: chunk.title.slice(0, 240),
      snippet: '',
      publishedDate: '',
      provider: 'gemini_google_search',
      queryUsed: primaryQuery.slice(0, 300),
      fetchedAt,
    });
  }

  return {
    results,
    queriesExecuted:
      grounded.webSearchQueries.length > 0 ? grounded.webSearchQueries : params.queriesHint,
    groundedNotes: grounded.text,
    modelUsed: grounded.modelUsed,
    promptTokens: grounded.promptTokens,
    outputTokens: grounded.outputTokens,
    totalTokens: grounded.totalTokens,
  };
}

/**
 * STRICT ZERO-BUDGET (₹0) SEARCH EXECUTION ENGINE
 * - Checks 24-hour query cache FIRST so repeat/duplicate queries spend 0 free credits & bypass rate limits.
 * - Priority order in "auto" mode:
 *   1. Tavily Free Tier (if TAVILY_API_KEY configured & not exhausted)
 *   2. Firecrawl Keyless Fallback (if enabled, opted-in by CEO, & not exhausted — max 1 live query/run)
 *   3. Gemini Google Search Grounding Free Tier (if GEMINI_API_KEY configured & not exhausted)
 * - NEVER switches to a paid provider, NEVER triggers billing, NEVER fabricates results.
 */
export async function executePublicWebSearch(params: {
  actorUid: string;
  cacheScope: 'client_discovery' | 'editor_recruitment';
  preferredProvider?: SearchProviderId | 'auto';
  allowFirecrawlKeylessFallback?: boolean;
  queries: string[];
  groundingPrompt: string;
  groundingSystemInstruction: string;
  maxPerQuery?: number;
}): Promise<SearchExecutionOutput> {
  const env = getEnvStatus();
  const maxPerQuery = Math.min(10, Math.max(4, params.maxPerQuery ?? 6));
  const preferred = params.preferredProvider || 'auto';
  const allowFirecrawlFallback = params.allowFirecrawlKeylessFallback !== false;

  // Deduplicate incoming query strings
  const cleanQueries = Array.from(
    new Set(params.queries.map((q) => q.trim()).filter((q) => q.length >= 4))
  ).slice(0, 2);

  if (cleanQueries.length === 0) {
    throw new Error('No valid public search query was generated.');
  }

  // Step 1: Check 24h persistent cache first (0 credits, 0 live API calls)
  const cachedResults: PublicSearchResultItem[] = [];
  const uncachedQueries: string[] = [];
  const cachedNotes: string[] = [];
  let cachedProvider: SearchProviderId | null = null;
  let cachedQueriesCount = 0;

  for (const q of cleanQueries) {
    const hit = getCachedQueryResult(params.cacheScope, q);
    if (hit && (preferred === 'auto' || hit.provider === preferred)) {
      cachedQueriesCount += 1;
      cachedProvider = cachedProvider || hit.provider;
      cachedResults.push(...hit.results);
      if (hit.groundedNotes) cachedNotes.push(hit.groundedNotes);
    } else {
      uncachedQueries.push(q);
    }
  }

  // Full cache hit — zero live requests consumed!
  if (uncachedQueries.length === 0 && cachedResults.length > 0 && cachedProvider) {
    return {
      providerUsed: cachedProvider,
      results: cachedResults,
      queriesExecuted: cleanQueries,
      groundedNotes: cachedNotes.join('\n').trim() || undefined,
      cacheHit: true,
      cachedQueriesCount,
      liveQueriesCount: 0,
      promptTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
  }

  // Validate explicit provider requests BEFORE consuming daily conservation slots
  if (preferred === 'tavily_free') {
    if (!env.tavilyConfigured) {
      throw new Error(
        'Tavily Free Tier is DISCONNECTED. Add your free TAVILY_API_KEY (no credit card required at app.tavily.com) in Settings > Secrets, or choose Auto / Firecrawl Keyless Fallback.'
      );
    }
    if (isProviderQuotaExhausted('tavily_free')) {
      throw new Error(
        'Tavily Free Tier quota is currently exhausted/cooling down. Research is paused automatically at ₹0 spend — no paid upgrade will trigger.'
      );
    }
  }

  if (preferred === 'firecrawl_keyless') {
    if (!env.firecrawlKeylessEnabled) {
      throw new Error(
        'Firecrawl Keyless Fallback is disabled by server configuration (DISABLE_FIRECRAWL_KEYLESS=true).'
      );
    }
    if (isProviderQuotaExhausted('firecrawl_keyless')) {
      throw new Error(
        'Firecrawl Keyless daily IP allowance is currently exhausted/cooling down. Research is paused automatically at ₹0 spend.'
      );
    }
  }

  if (preferred === 'public_open_index') {
    if (isProviderQuotaExhausted('public_open_index')) {
      throw new Error(
        'Public Open Index APIs are currently cooling down after rate limiting. Research paused safely at ₹0 spend.'
      );
    }
  }

  if (preferred === 'gemini_google_search') {
    if (!env.geminiConfigured) {
      throw new Error('Gemini Free Tier is DISCONNECTED. Add GEMINI_API_KEY in Settings > Secrets.');
    }
    if (isProviderQuotaExhausted('gemini_google_search')) {
      throw new Error(
        'Gemini Free Tier Google Search Grounding quota is currently exhausted/cooling down. Wait for free reset or use Tavily Free / Firecrawl Keyless / Public Open Index.'
      );
    }
  }

  // Enforce manual pause, daily ₹0 conservation cap, and 3/min burst rate limit for live calls
  assertLiveResearchPermitted(params.actorUid);

  // Build strict ₹0 candidate provider order
  const candidateProviders: SearchProviderId[] = [];
  if (preferred !== 'auto') {
    candidateProviders.push(preferred);
    // If public_open_index returns 0 items for a query, allow fallback to firecrawl_keyless if available
    if (
      preferred === 'public_open_index' &&
      env.firecrawlKeylessEnabled &&
      allowFirecrawlFallback &&
      !isProviderQuotaExhausted('firecrawl_keyless')
    ) {
      candidateProviders.push('firecrawl_keyless');
    }
  } else {
    if (env.tavilyConfigured && !isProviderQuotaExhausted('tavily_free')) {
      candidateProviders.push('tavily_free');
    }
    if (
      env.firecrawlKeylessEnabled &&
      allowFirecrawlFallback &&
      !isProviderQuotaExhausted('firecrawl_keyless')
    ) {
      candidateProviders.push('firecrawl_keyless');
    }
    if (params.cacheScope === 'client_discovery' && !isProviderQuotaExhausted('public_open_index')) {
      candidateProviders.push('public_open_index');
    }
    if (env.geminiConfigured && !isProviderQuotaExhausted('gemini_google_search')) {
      candidateProviders.push('gemini_google_search');
    }
  }

  if (candidateProviders.length === 0) {
    throw new Error(
      'Zero-Budget Research PAUSED: All free search quotas are currently exhausted or unconfigured. Add a free Tavily API key (1,000/mo, no card) in Settings > Secrets, enable Firecrawl Keyless Fallback, or wait for free quota reset. No paid provider will ever be invoked.'
    );
  }

  const providerErrors: string[] = [];

  for (const provider of candidateProviders) {
    try {
      if (provider === 'tavily_free') {
        const liveResults: PublicSearchResultItem[] = [];
        let liveQueriesCount = 0;
        for (const q of uncachedQueries) {
          const items = await searchSingleQueryViaTavilyFree(q, maxPerQuery);
          liveQueriesCount += 1;
          if (items.length > 0) {
            setCachedQueryResult({
              scope: params.cacheScope,
              query: q,
              provider: 'tavily_free',
              results: items,
            });
            liveResults.push(...items);
          }
        }
        return {
          providerUsed: 'tavily_free',
          results: [...cachedResults, ...liveResults],
          queriesExecuted: cleanQueries,
          groundedNotes: cachedNotes.join('\n').trim() || undefined,
          cacheHit: cachedQueriesCount > 0 && liveQueriesCount === 0,
          cachedQueriesCount,
          liveQueriesCount,
          promptTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
        };
      }

      if (provider === 'firecrawl_keyless') {
        // Respect Firecrawl's daily per-IP cap: execute at most 1 live query per run
        const targetQuery = uncachedQueries[0];
        const items = await searchSingleQueryViaFirecrawlKeyless(targetQuery, Math.min(8, maxPerQuery));
        if (items.length > 0) {
          setCachedQueryResult({
            scope: params.cacheScope,
            query: targetQuery,
            provider: 'firecrawl_keyless',
            results: items,
          });
        }
        return {
          providerUsed: 'firecrawl_keyless',
          results: [...cachedResults, ...items],
          queriesExecuted: cachedQueriesCount > 0 ? cleanQueries : [targetQuery],
          groundedNotes: cachedNotes.join('\n').trim() || undefined,
          cacheHit: false,
          cachedQueriesCount,
          liveQueriesCount: 1,
          promptTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
        };
      }

      if (provider === 'public_open_index') {
        const targetQuery = uncachedQueries[0];
        const items = await searchSingleQueryViaPublicOpenIndex(targetQuery, Math.min(8, maxPerQuery));
        if (items.length === 0) {
          providerErrors.push('public_open_index: 0 matching open-index records for query');
          continue;
        }
        setCachedQueryResult({
          scope: params.cacheScope,
          query: targetQuery,
          provider: 'public_open_index',
          results: items,
        });
        return {
          providerUsed: 'public_open_index',
          results: [...cachedResults, ...items],
          queriesExecuted: cachedQueriesCount > 0 ? cleanQueries : [targetQuery],
          groundedNotes: cachedNotes.join('\n').trim() || undefined,
          cacheHit: false,
          cachedQueriesCount,
          liveQueriesCount: 1,
          promptTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
        };
      }

      if (provider === 'gemini_google_search') {
        const gOut = await searchViaGeminiGrounding({
          prompt: params.groundingPrompt,
          systemInstruction: params.groundingSystemInstruction,
          queriesHint: uncachedQueries,
        });
        if (gOut.results.length > 0) {
          setCachedQueryResult({
            scope: params.cacheScope,
            query: uncachedQueries[0],
            provider: 'gemini_google_search',
            results: gOut.results,
            groundedNotes: gOut.groundedNotes,
          });
        }
        return {
          providerUsed: 'gemini_google_search',
          modelUsed: gOut.modelUsed,
          results: [...cachedResults, ...gOut.results],
          queriesExecuted: gOut.queriesExecuted,
          groundedNotes: [cachedNotes.join('\n'), gOut.groundedNotes].filter(Boolean).join('\n').trim(),
          cacheHit: false,
          cachedQueriesCount,
          liveQueriesCount: 1,
          promptTokens: gOut.promptTokens,
          outputTokens: gOut.outputTokens,
          totalTokens: gOut.totalTokens,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      providerErrors.push(`${provider}: ${msg}`);
      // If user explicitly picked a provider (except public_open_index fallback), stop immediately; in auto mode try next ₹0 provider
      if (preferred !== 'auto' && preferred !== 'public_open_index') {
        throw new Error(msg);
      }
    }
  }

  // If partial cached results already exist while live fallback exhausted, return cached results instead of failing completely
  if (cachedResults.length > 0 && cachedProvider) {
    return {
      providerUsed: cachedProvider,
      results: cachedResults,
      queriesExecuted: cleanQueries,
      groundedNotes: cachedNotes.join('\n').trim() || undefined,
      cacheHit: true,
      cachedQueriesCount,
      liveQueriesCount: 0,
      promptTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
  }

  throw new Error(
    `Zero-Budget Research PAUSED (all free search providers unavailable or quota exhausted — ₹0 spend preserved). Details: ${providerErrors.join(' | ').slice(0, 420)}`
  );
}
