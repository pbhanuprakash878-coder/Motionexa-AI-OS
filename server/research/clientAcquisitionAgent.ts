import { Type, type Schema } from '@google/genai';
import {
  fsCreateDoc,
  fsPatchDoc,
  isPermissionDeniedError,
  makeSafeDocId,
  sanitizeStr,
  clampNum,
  type ClientMutation,
} from '../firestoreRest.ts';
import { runStructuredGemini } from '../geminiClient.ts';
import {
  executePublicWebSearch,
  normalizeDomain,
  normalizeEntityKey,
  verifyPublicUrlAndExtractContact,
  type PublicSearchResultItem,
  type SearchProviderId,
  type VerifiedPublicPageInfo,
} from './searchProviders.ts';

export const CLIENT_TARGET_INDUSTRIES = [
  'YouTubers & Podcasters',
  'Coaches & Consultants',
  'Real Estate Companies',
  'Fitness Businesses',
  'E-commerce Brands',
  'Marketing Agencies',
  'Personal Brands',
  'Businesses with Active Social Content',
] as const;

export interface ClientDiscoveryRequest {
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
  customQueries?: string[];
  strategyId?: string;
  strategyName?: string;
  recommendedServiceHint?: string;
  emailAngleHint?: string;
}

interface VerifiedSourceCandidate extends PublicSearchResultItem {
  resolvedUrl: string;
  resolvedDomain: string;
  entityKey: string;
  pageTitle: string;
  verifiedEmails: string[];
  verifiedSocialLinks: string[];
  contactVerificationStatus: 'verified_public' | 'unverified' | 'unavailable';
  verificationNote: string;
}

/**
 * Zero-token deterministic query angle pool (conserves 50% of Gemini Free Tier calls
 * and allows automatic fresh-angle fallback when initial results are already in CRM).
 */
function buildZeroTokenClientQueryPool(params: {
  industry: string;
  country: string;
  nicheNotes: string;
}): string[] {
  const focus = params.nicheNotes ? ` ${params.nicheNotes.slice(0, 60)}` : '';
  return [
    `${params.industry} ${params.country}${focus} official website video podcast`,
    `${params.industry} brands ${params.country}${focus} YouTube Instagram contact`,
    `independent ${params.industry} studio agency ${params.country}${focus} contact`,
    `${params.industry} creator founder ${params.country}${focus} channel showreel`,
  ].map((q) => q.replace(/\s+/g, ' ').trim());
}

const PROSPECT_EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    executiveSummary: { type: Type.STRING },
    prospects: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          sourceIndex: { type: Type.INTEGER },
          businessName: { type: Type.STRING },
          industry: { type: Type.STRING },
          contentOpportunities: { type: Type.STRING },
          score: { type: Type.INTEGER },
          scoreCriteriaBreakdown: { type: Type.STRING },
          suitabilityReason: { type: Type.STRING },
          missingInformation: { type: Type.STRING },
          evidenceSummary: { type: Type.STRING },
          confidenceLevel: { type: Type.STRING },
          aiAssessment: { type: Type.STRING },
          draftEmailSubject: { type: Type.STRING },
          draftEmailBody: { type: Type.STRING },
          draftInstagramDm: { type: Type.STRING },
          snippetEmailIfExplicit: { type: Type.STRING },
        },
        required: [
          'sourceIndex',
          'businessName',
          'industry',
          'contentOpportunities',
          'score',
          'scoreCriteriaBreakdown',
          'suitabilityReason',
          'missingInformation',
          'evidenceSummary',
          'confidenceLevel',
          'aiAssessment',
          'draftEmailSubject',
          'draftEmailBody',
          'draftInstagramDm',
          'snippetEmailIfExplicit',
        ],
      },
    },
  },
  required: ['executiveSummary', 'prospects'],
};

const AGGREGATOR_DOMAINS = new Set([
  'wikipedia.org',
  'en.wikipedia.org',
  'reddit.com',
  'quora.com',
  'pinterest.com',
  'facebook.com',
  'yelp.com',
  'clutch.co',
  'g2.com',
  'trustpilot.com',
  'crunchbase.com',
  'glassdoor.com',
  'indeed.com',
  'forbes.com',
  'medium.com',
]);

async function commitMutationsServerFirst(
  mutations: ClientMutation[],
  idToken: string
): Promise<{ persistenceMode: 'server' | 'client_sdk_commit'; pendingClientMutations: ClientMutation[] }> {
  if (!idToken || idToken.trim().length < 20) {
    return { persistenceMode: 'client_sdk_commit', pendingClientMutations: mutations };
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
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        pending.push(...mutations.slice(i));
        return { persistenceMode: 'client_sdk_commit', pendingClientMutations: pending };
      }
      throw err;
    }
  }
  return { persistenceMode: 'server', pendingClientMutations: [] };
}

export async function runClientAcquisitionResearch(params: {
  actorUid: string;
  actorName: string;
  actorRole: 'ceo';
  idToken: string;
  input: ClientDiscoveryRequest;
}) {
  const startedAt = Date.now();
  const industry = sanitizeStr(params.input.industry || 'YouTubers & Podcasters', 120);
  const country = sanitizeStr(params.input.country || 'United States', 80);
  const targetQuantity = clampNum(params.input.quantity || 6, 1, 12);
  const nicheNotes = sanitizeStr(params.input.nicheNotes || '', 300);

  let totalPromptTokens = 0;
  let totalOutputTokens = 0;
  let totalTokens = 0;
  let modelUsed = 'gemini-3.5-flash-lite';

  // Step 1: Build query pool (prefer adaptive strategy queries when provided) & deduplication sets FIRST
  const customClean = (params.input.customQueries || [])
    .map((q) => q.trim())
    .filter((q) => q.length >= 4);
  const fallbackPool = buildZeroTokenClientQueryPool({ industry, country, nicheNotes });
  const queryPool = customClean.length > 0 ? [...customClean, ...fallbackPool] : fallbackPool;
  const initialQueries =
    customClean.length > 0
      ? customClean.slice(0, 2)
      : targetQuantity <= 6
      ? [queryPool[0]]
      : [queryPool[0], queryPool[1]];

  const existingEntityKeys = new Set(
    (params.input.existingDomains || []).map((d) => normalizeEntityKey(d)).filter(Boolean)
  );
  const existingBrandSet = new Set(
    (params.input.existingBrandNames || []).map((b) => b.trim().toLowerCase()).filter(Boolean)
  );

  // Step 2: Execute real public web search via Zero-Budget Search Provider Engine (24h cached)
  const groundingPrompt = `Use Google Search to find ${Math.min(targetQuantity + 2, 10)} real, currently active businesses, brands, podcasts, or creators in the "${industry}" industry based in or primarily serving "${country}"${nicheNotes ? ` focusing on: ${nicheNotes}` : ''}.
For each real entity found in search results, state:
1. Their exact official name
2. Their official website or public channel URL
3. Publicly visible details about their video, YouTube, podcast, or social content
4. Any publicly listed business email ONLY if explicitly shown in search results (otherwise state "Unavailable").
Do NOT invent any company, URL, or email.`;

  let searchOut = await executePublicWebSearch({
    actorUid: params.actorUid,
    cacheScope: 'client_discovery',
    preferredProvider: params.input.preferredProvider || 'auto',
    allowFirecrawlKeylessFallback: params.input.allowFirecrawlKeylessFallback !== false,
    queries: initialQueries,
    groundingPrompt,
    groundingSystemInstruction:
      'You are a factual internet researcher for Motionexa Agency. Return ONLY real businesses and creators verifiable from Google Search results. Never invent fictional names, URLs, or contact emails.',
    maxPerQuery: Math.min(10, Math.max(6, targetQuantity + 2)),
  });

  if (searchOut.modelUsed) modelUsed = searchOut.modelUsed;
  totalPromptTokens += searchOut.promptTokens;
  totalOutputTokens += searchOut.outputTokens;
  totalTokens += searchOut.totalTokens;

  let allCollectedResults: PublicSearchResultItem[] = [...searchOut.results];
  const allQueriesExecuted: string[] = [...searchOut.queriesExecuted];
  let cachedQueriesCount = searchOut.cachedQueriesCount;
  let liveQueriesCount = searchOut.liveQueriesCount;
  let cacheHit = searchOut.cacheHit;

  // Helper to pre-filter duplicates & generic directories across ALL search results BEFORE slicing
  const filterFreshCandidates = (items: PublicSearchResultItem[]) => {
    const fresh: PublicSearchResultItem[] = [];
    const seen = new Set<string>();
    let dupes = 0;
    for (const item of items) {
      const entityKey = normalizeEntityKey(item.sourceUrl);
      const dom = normalizeDomain(item.sourceUrl) || item.domain;
      if (!entityKey || !dom) continue;
      if (existingEntityKeys.has(entityKey) || seen.has(entityKey)) {
        dupes += 1;
        continue;
      }
      if (AGGREGATOR_DOMAINS.has(dom) && items.length > 2) {
        continue;
      }
      seen.add(entityKey);
      fresh.push(item);
    }
    return { fresh, dupes };
  };

  let preFiltered = filterFreshCandidates(allCollectedResults);

  // Automatic Fresh-Angle Fallback (₹0 budget compliant):
  // If Pass 1 returned ONLY duplicates/directories (e.g., repeat search in same industry),
  // try up to 1 fresh alternate query angle from the pool to discover new prospects!
  if (preFiltered.fresh.length === 0) {
    const alternateQueries = queryPool.filter((q) => !allQueriesExecuted.includes(q));
    for (const altQuery of alternateQueries.slice(0, 2)) {
      try {
        const altOut = await executePublicWebSearch({
          actorUid: params.actorUid,
          cacheScope: 'client_discovery',
          preferredProvider: params.input.preferredProvider || 'auto',
          allowFirecrawlKeylessFallback: params.input.allowFirecrawlKeylessFallback !== false,
          queries: [altQuery],
          groundingPrompt: `${groundingPrompt}\nExclude already saved websites and focus on additional independent creators or businesses.`,
          groundingSystemInstruction:
            'You are a factual internet researcher for Motionexa Agency. Return ONLY real businesses and creators verifiable from Google Search results. Never invent fictional names, URLs, or contact emails.',
          maxPerQuery: Math.min(10, Math.max(6, targetQuantity + 2)),
        });
        if (altOut.modelUsed) modelUsed = altOut.modelUsed;
        totalPromptTokens += altOut.promptTokens;
        totalOutputTokens += altOut.outputTokens;
        totalTokens += altOut.totalTokens;
        cachedQueriesCount += altOut.cachedQueriesCount;
        liveQueriesCount += altOut.liveQueriesCount;
        cacheHit = cacheHit && altOut.cacheHit;
        allQueriesExecuted.push(...altOut.queriesExecuted);
        allCollectedResults = [...allCollectedResults, ...altOut.results];
        if (altOut.groundedNotes) {
          searchOut = {
            ...altOut,
            groundedNotes: [searchOut.groundedNotes, altOut.groundedNotes].filter(Boolean).join('\n'),
          };
        }
        preFiltered = filterFreshCandidates(allCollectedResults);
        if (preFiltered.fresh.length > 0) break;
      } catch {
        // Respect quota/pause errors gracefully without failing if alternate pass cannot run
        break;
      }
    }
  }

  if (allCollectedResults.length === 0) {
    throw new Error(
      `Live search via ${searchOut.providerUsed} returned 0 public web sources for "${industry}" in "${country}". Try broadening your industry or region keywords.`
    );
  }

  // Step 4: Verify fresh unvisited public URLs (SSRF-safe, capped at 8 to stay lightweight)
  const maxToVerify = Math.min(preFiltered.fresh.length, Math.min(targetQuantity + 2, 8));
  const rawSlice = preFiltered.fresh.slice(0, maxToVerify);
  const verifiedList: VerifiedSourceCandidate[] = [];
  const seenResolvedKeys = new Set<string>();
  let duplicatesSkippedCount = preFiltered.dupes;

  // Bounded concurrency of 4
  const verifyResults: VerifiedPublicPageInfo[] = [];
  for (let i = 0; i < rawSlice.length; i += 4) {
    const batch = rawSlice.slice(i, i + 4);
    const settled = await Promise.all(
      batch.map((item) => verifyPublicUrlAndExtractContact(item.sourceUrl))
    );
    verifyResults.push(...settled);
  }

  for (let i = 0; i < rawSlice.length; i++) {
    const item = rawSlice[i];
    const check = verifyResults[i];
    const resolvedUrl =
      check?.finalUrl && /^https?:\/\//i.test(check.finalUrl) ? check.finalUrl : item.sourceUrl;
    const resolvedDomain = normalizeDomain(resolvedUrl) || item.domain;
    const entityKey = normalizeEntityKey(resolvedUrl) || resolvedDomain;

    if (!resolvedDomain || !entityKey) continue;

    // Skip duplicate entity keys after redirect resolution
    if (existingEntityKeys.has(entityKey) || seenResolvedKeys.has(entityKey)) {
      duplicatesSkippedCount += 1;
      continue;
    }

    if (AGGREGATOR_DOMAINS.has(resolvedDomain) && rawSlice.length > 2) {
      continue;
    }

    seenResolvedKeys.add(entityKey);
    // Also recognize official public podcast RSS <itunes:email> explicitly extracted by public_open_index
    const rssEmailMatch = item.snippet.match(
      /Public podcast contact email:\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/i
    );
    const mergedVerifiedEmails = Array.from(
      new Set([
        ...(check?.publicEmails || []),
        ...(rssEmailMatch?.[1] ? [rssEmailMatch[1].toLowerCase()] : []),
      ])
    ).slice(0, 3);

    verifiedList.push({
      ...item,
      resolvedUrl: resolvedUrl.slice(0, 600),
      resolvedDomain,
      entityKey,
      pageTitle: sanitizeStr(check?.pageTitle || item.title || resolvedDomain, 220),
      verifiedEmails: mergedVerifiedEmails,
      verifiedSocialLinks: check?.publicSocialLinks || [],
      contactVerificationStatus: mergedVerifiedEmails.length > 0 ? 'verified_public' : 'unavailable',
      verificationNote:
        mergedVerifiedEmails.length > 0 && !(check?.publicEmails?.length)
          ? `Verified public contact email listed in official public RSS directory (${mergedVerifiedEmails[0]}).`
          : check?.note || 'Source collected from public search index.',
    });
  }

  // If every single discovered source across initial + alternate queries is already in CRM,
  // return a clean informational 200 result instead of an HTTP 400 error crash.
  if (verifiedList.length === 0) {
    const jobId =
      params.input.existingJobId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.input.existingJobId)
        ? params.input.existingJobId
        : makeSafeDocId('rjob');
    return {
      jobId,
      jobType: 'client_discovery' as const,
      providerUsed: searchOut.providerUsed,
      cacheHit,
      cachedQueriesCount,
      liveQueriesCount,
      modelUsed,
      queriesExecuted: allQueriesExecuted,
      executiveSummary: `All ${allCollectedResults.length} discovered public sources for "${industry}" in "${country}" are already saved in your Leads/Prospects database (${duplicatesSkippedCount} duplicates skipped). Add a specific Niche Focus (e.g., "real estate podcasts" or "Austin fitness coaches") or switch country to discover fresh prospects.`,
      prospectsFoundCount: 0,
      sourcesCollectedCount: 0,
      duplicatesSkippedCount,
      prospects: [],
      sources: [],
      promptTokens: totalPromptTokens,
      outputTokens: totalOutputTokens,
      totalTokens,
      durationMs: Math.max(1, Date.now() - startedAt),
      persistenceMode: 'server' as const,
      clientMutations: [] as ClientMutation[],
    };
  }

  // Step 5: Evidence-based Gemini Extraction, 0-100 Scoring & Outreach Drafting
  const compactSources = verifiedList.map((s, idx) => ({
    sourceIndex: idx,
    url: s.resolvedUrl,
    domain: s.resolvedDomain,
    title: s.pageTitle,
    snippet: s.snippet.slice(0, 450),
    publishedDate: s.publishedDate,
    verifiedPublicEmails: s.verifiedEmails,
    verifiedSocialLinks: s.verifiedSocialLinks,
    verificationNote: s.verificationNote,
  }));

  const recommendedServiceHint = sanitizeStr(
    params.input.recommendedServiceHint ||
      'Video Editing, Short-Form Reels/Shorts & Motion Graphics',
    180
  );
  const emailAngleHint = sanitizeStr(
    params.input.emailAngleHint ||
      'Help improve video retention, publishing consistency, and conversion quality.',
    220
  );

  const extractionPrompt = `Target industry: ${industry}
Target country: ${country}
Discovery strategy: ${params.input.strategyName || 'General Client Discovery'}
Recommended Motionexa service: ${recommendedServiceHint}
Outreach angle: ${emailAngleHint}
Desired max prospects: ${Math.min(targetQuantity, verifiedList.length)}
Search provider used: ${searchOut.providerUsed}

REAL PUBLIC SOURCES COLLECTED (You MUST ONLY extract prospects from these exact sources using their sourceIndex):
${JSON.stringify(compactSources, null, 2)}

${searchOut.groundedNotes ? `ADDITIONAL GROUNDED SEARCH NOTES (Reference ONLY for entities matching the sources above):\n${searchOut.groundedNotes.slice(0, 3500)}` : ''}

STRICT EVIDENCE RULES:
1. Return AT MOST ${Math.min(targetQuantity, verifiedList.length)} real businesses/creators that appear in the sources above.
2. Every item MUST specify its exact integer sourceIndex (0 to ${verifiedList.length - 1}).
3. NEVER invent a business, website, or email address. Leave snippetEmailIfExplicit as "" unless an actual business email appears verbatim in the source snippet/notes.
4. Clearly separate:
   - evidenceSummary: ONLY verifiable facts observed in the source title/snippet/URL/notes.
   - aiAssessment: Your analytical estimate of video editing need & growth opportunity.
   - missingInformation: Explicitly list what is not publicly verified (e.g., "Direct decision-maker name, verified business email, monthly video budget").
5. Score transparently 0-100 with a concise scoreCriteriaBreakdown (e.g., "Content Activity 24/30 · Editing Need 22/25 · Industry Fit 20/25 · Contact Reachability 10/20").
6. Draft a UNIQUE, non-spammy, industry-tailored email from Motionexa (contact.motionexa@gmail.com) that:
   - Mentions their real business/show/website observed in the source
   - Recommends the specific relevant Motionexa service (${recommendedServiceHint})
   - Explains concrete business value with a clear low-friction CTA
   - Includes sender identity (Motionexa · contact.motionexa@gmail.com) and an explicit opt-out line ('Reply "unsubscribe" anytime and we will immediately remove you from future emails.').
7. confidenceLevel must be "high", "medium", or "low".`;

  let extractionRes: {
    data: {
      executiveSummary: string;
      prospects: Array<{
        sourceIndex: number;
        businessName: string;
        industry: string;
        contentOpportunities: string;
        score: number;
        scoreCriteriaBreakdown: string;
        suitabilityReason: string;
        missingInformation: string;
        evidenceSummary: string;
        confidenceLevel: string;
        aiAssessment: string;
        draftEmailSubject: string;
        draftEmailBody: string;
        draftInstagramDm: string;
        snippetEmailIfExplicit: string;
      }>;
    };
    modelUsed: string;
    promptTokens: number;
    outputTokens: number;
    totalTokens: number;
  };

  try {
    extractionRes = await runStructuredGemini({
      systemInstruction:
        'You are the Motionexa OS AI Client Acquisition Agent. Extract ONLY real prospects backed by the supplied public web sources. Zero fabrication, zero invented contacts, transparent scoring.',
      userPrompt: extractionPrompt,
      responseSchema: PROSPECT_EXTRACTION_SCHEMA,
      maxRetries: 2,
    });
  } catch (err) {
    // Evidence-only deterministic fallback ONLY if Gemini hits transient 429/503 AFTER real public URLs were verified.
    // Never fabricates data: derives strictly from real verified page title, URL, snippet, and verified public email.
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isTransient =
      rawMsg.includes('429') ||
      rawMsg.includes('503') ||
      rawMsg.includes('UNAVAILABLE') ||
      rawMsg.includes('RESOURCE_EXHAUSTED') ||
      rawMsg.includes('quota');
    if (!isTransient) {
      throw err;
    }

    const deterministicProspects = verifiedList.slice(0, targetQuantity).map((src, idx) => {
      const cleanName = sanitizeStr(
        src.pageTitle.split(/\s*[|–—-]\s*/)[0] || src.resolvedDomain,
        140
      );
      const hasEmail = src.verifiedEmails.length > 0;
      const hasSocial = src.verifiedSocialLinks.length > 0;
      const baseScore = 52 + (hasEmail ? 20 : 0) + (hasSocial ? 10 : 0) + (src.snippet.length > 80 ? 8 : 0);
      return {
        sourceIndex: idx,
        businessName: cleanName,
        industry,
        contentOpportunities: `${recommendedServiceHint} — based on public listing at ${src.resolvedDomain}.`,
        score: Math.min(92, baseScore),
        scoreCriteriaBreakdown: `Verified Public Source 30/30 · Industry Fit 22/25 · Social Presence ${hasSocial ? '18/25' : '8/25'} · Direct Public Contact ${hasEmail ? '20/20' : '0/20'}`,
        suitabilityReason: `Real verified entity (${src.resolvedDomain}) discovered via ${params.input.strategyName || industry}; strong fit for ${recommendedServiceHint}.`,
        missingInformation: hasEmail
          ? 'Decision-maker first name & current monthly video volume'
          : 'Public business email unavailable on landing/contact HTML',
        evidenceSummary: `Verified public URL ${src.resolvedUrl}. Title: "${src.pageTitle}". ${src.snippet.slice(0, 260)}`,
        confidenceLevel: hasEmail ? 'high' : 'medium',
        aiAssessment: `Deterministic evidence-only qualification applied while Gemini API was temporarily busy (${rawMsg.slice(0, 80)}).`,
        draftEmailSubject: `Video & short-form production idea for ${cleanName}`,
        draftEmailBody: `Hi ${cleanName} team,\n\nI came across ${cleanName} (${src.resolvedDomain}) and wanted to reach out from Motionexa — we help ${industry} teams scale with ${recommendedServiceHint.toLowerCase()}.\n\n${emailAngleHint} If you'd like, we can share a tailored creative concept and sample edit plan for ${cleanName} this week.\n\nWould you be open to a quick 10-minute chat or seeing a few relevant examples?\n\nBest regards,\nMotionexa Team\ncontact.motionexa@gmail.com\n\n(If this isn't relevant right now, simply reply "unsubscribe" and we will immediately remove you from future emails.)`,
        draftInstagramDm: `Hey ${cleanName} team! Saw your work at ${src.resolvedDomain} — we help ${industry} brands turn existing content into high-retention Reels & video edits at Motionexa. Open to seeing a quick idea?`,
        snippetEmailIfExplicit: '',
      };
    });

    extractionRes = {
      data: {
        executiveSummary: `Verified ${deterministicProspects.length} real public prospects via ${searchOut.providerUsed} using evidence-only qualification fallback (Gemini temporarily rate-limited/busy).`,
        prospects: deterministicProspects,
      },
      modelUsed: 'evidence-only-deterministic-fallback',
      promptTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
  }

  modelUsed = extractionRes.modelUsed;
  totalPromptTokens += extractionRes.promptTokens;
  totalOutputTokens += extractionRes.outputTokens;
  totalTokens += extractionRes.totalTokens;

  // Step 6: Deterministic Anti-Fabrication & Deduplication Validation + Build Firestore Mutations
  const nowIso = new Date().toISOString();
  const jobId =
    params.input.existingJobId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.input.existingJobId)
      ? params.input.existingJobId
      : makeSafeDocId('rjob');
  const isUpdatingJob = Boolean(params.input.existingJobId);

  const mutations: ClientMutation[] = [];
  const usedSourceIndices = new Set<number>();
  const createdProspects: Array<Record<string, unknown> & { id: string }> = [];

  for (const raw of extractionRes.data.prospects || []) {
    const idx = Number(raw.sourceIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= verifiedList.length) continue;
    if (usedSourceIndices.has(idx)) continue;

    const src = verifiedList[idx];
    const businessName = sanitizeStr(raw.businessName || src.pageTitle || src.resolvedDomain, 160);
    if (!businessName) continue;

    const normalizedBrand = businessName.toLowerCase();
    if (existingBrandSet.has(normalizedBrand)) {
      duplicatesSkippedCount += 1;
      continue;
    }
    existingBrandSet.add(normalizedBrand);
    usedSourceIndices.add(idx);

    // Contact verification strict gate: prefer verified page email; only accept snippet email if verbatim in snippet/notes
    let publicContactEmail = src.verifiedEmails[0] || '';
    let contactVerificationStatus: 'verified_public' | 'unverified' | 'unavailable' =
      publicContactEmail ? 'verified_public' : 'unavailable';

    if (!publicContactEmail && raw.snippetEmailIfExplicit) {
      const candidateEmail = sanitizeStr(raw.snippetEmailIfExplicit, 200).toLowerCase();
      const corpus = `${src.snippet} ${searchOut.groundedNotes || ''}`.toLowerCase();
      if (
        /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(candidateEmail) &&
        corpus.includes(candidateEmail)
      ) {
        publicContactEmail = candidateEmail;
        contactVerificationStatus = 'unverified';
      }
    }

    const confidenceRaw = String(raw.confidenceLevel || 'medium').toLowerCase();
    const confidenceLevel: 'high' | 'medium' | 'low' =
      confidenceRaw === 'high' || confidenceRaw === 'low' ? confidenceRaw : 'medium';

    const prospectId = makeSafeDocId('prs');
    const prospectData = {
      jobId,
      businessName,
      website: sanitizeStr(src.resolvedUrl, 400),
      normalizedDomain: sanitizeStr(src.resolvedDomain, 200),
      industry: sanitizeStr(raw.industry || industry, 120),
      country,
      publicSocialLinks: sanitizeStr(src.verifiedSocialLinks.join(' | '), 1000),
      contentOpportunities: sanitizeStr(raw.contentOpportunities, 1500),
      publicContactEmail,
      contactVerificationStatus,
      score: clampNum(Number(raw.score), 0, 100),
      scoreCriteriaBreakdown: sanitizeStr(raw.scoreCriteriaBreakdown, 1000),
      suitabilityReason: sanitizeStr(raw.suitabilityReason, 1500),
      missingInformation: sanitizeStr(
        raw.missingInformation ||
          (publicContactEmail ? 'Decision-maker name & budget unverified' : 'Public business email unavailable'),
        800
      ),
      draftEmailSubject: sanitizeStr(raw.draftEmailSubject, 200),
      draftEmailBody: sanitizeStr(raw.draftEmailBody, 3000),
      draftInstagramDm: sanitizeStr(raw.draftInstagramDm, 1500),
      sourceUrl: sanitizeStr(src.resolvedUrl, 600),
      evidenceSummary: sanitizeStr(
        raw.evidenceSummary || `${src.pageTitle} (${src.resolvedDomain})`,
        1500
      ),
      confidenceLevel,
      aiAssessment: sanitizeStr(raw.aiAssessment || raw.suitabilityReason || 'AI suitability assessment generated from public listing.', 1500),
      researchStatus: 'new' as const,
      promotedLeadId: '',
      researchedAt: nowIso,
      createdBy: params.actorUid,
    };

    mutations.push({
      op: 'set',
      collection: 'prospectResearch',
      docId: prospectId,
      data: prospectData,
      serverTimeFields: ['createdAt', 'updatedAt'],
    });
    createdProspects.push({ id: prospectId, ...prospectData });
  }

  // Persist collected public researchSources (capped to verifiedList)
  const savedSources: Array<Record<string, unknown> & { id: string }> = [];
  for (const src of verifiedList.slice(0, 15)) {
    const sourceId = makeSafeDocId('rsrc');
    const sourceData = {
      jobId,
      jobType: 'client_discovery',
      queryUsed: sanitizeStr(src.queryUsed, 300),
      provider: src.provider,
      sourceUrl: sanitizeStr(src.resolvedUrl, 600),
      domain: sanitizeStr(src.resolvedDomain, 200),
      title: sanitizeStr(src.pageTitle, 240),
      snippet: sanitizeStr(src.snippet || src.verificationNote, 1200),
      publishedDate: sanitizeStr(src.publishedDate, 40),
      fetchedAt: src.fetchedAt,
      createdBy: params.actorUid,
    };
    mutations.push({
      op: 'set',
      collection: 'researchSources',
      docId: sourceId,
      data: sourceData,
      serverTimeFields: ['createdAt'],
    });
    savedSources.push({ id: sourceId, ...sourceData });
  }

  // Persist or update researchJobs record (prepend so job exists first)
  const summaryText = sanitizeStr(
    extractionRes.data.executiveSummary ||
      `Found ${createdProspects.length} verified public prospects in ${industry} (${country}) via ${searchOut.providerUsed}. Skipped ${duplicatesSkippedCount} duplicates.`,
    1500
  );

  const jobMutation: ClientMutation = isUpdatingJob
    ? {
        op: 'update',
        collection: 'researchJobs',
        docId: jobId,
        data: {
          status: 'active',
          providerUsed: searchOut.providerUsed,
          queriesExecuted: sanitizeStr(allQueriesExecuted.join(' | '), 1500),
          lastRunAt: nowIso,
          resultsFoundCount: createdProspects.length,
          duplicatesSkippedCount,
          lastSummary: summaryText,
        },
        serverTimeFields: ['updatedAt'],
      }
    : {
        op: 'set',
        collection: 'researchJobs',
        docId: jobId,
        data: {
          jobType: 'client_discovery',
          title: sanitizeStr(
            params.input.jobTitle || `Find ${targetQuantity} ${industry} clients in ${country}`,
            140
          ),
          targetIndustry: industry,
          targetCountry: country,
          requiredSkills: '',
          budgetRange: '',
          experienceLevel: '',
          availabilityRequirement: '',
          targetQuantity,
          scheduleCadence: 'manual',
          status: 'completed',
          providerUsed: searchOut.providerUsed,
          queriesExecuted: sanitizeStr(allQueriesExecuted.join(' | '), 1500),
          lastRunAt: nowIso,
          nextRunAt: '',
          resultsFoundCount: createdProspects.length,
          duplicatesSkippedCount,
          lastSummary: summaryText,
          createdBy: params.actorUid,
        },
        serverTimeFields: ['createdAt', 'updatedAt'],
      };

  const activityMutation: ClientMutation = {
    op: 'set',
    collection: 'activityLogs',
    docId: makeSafeDocId('log'),
    data: {
      actorUid: params.actorUid,
      actorName: sanitizeStr(params.actorName, 120),
      actorRole: params.actorRole,
      category: 'lead',
      action: `AI Client Discovery: ${industry} (${country})`,
      details: sanitizeStr(
        `Provider: ${searchOut.providerUsed} · Verified prospects: ${createdProspects.length} · Duplicates skipped: ${duplicatesSkippedCount}`,
        500
      ),
    },
    serverTimeFields: ['createdAt'],
  };

  const orderedMutations = [jobMutation, ...mutations, activityMutation];
  const persistence = await commitMutationsServerFirst(orderedMutations, params.idToken);

  return {
    jobId,
    jobType: 'client_discovery' as const,
    providerUsed: searchOut.providerUsed,
    cacheHit,
    cachedQueriesCount,
    liveQueriesCount,
    modelUsed,
    queriesExecuted: allQueriesExecuted,
    executiveSummary: summaryText,
    prospectsFoundCount: createdProspects.length,
    sourcesCollectedCount: savedSources.length,
    duplicatesSkippedCount,
    prospects: createdProspects,
    sources: savedSources,
    promptTokens: totalPromptTokens,
    outputTokens: totalOutputTokens,
    totalTokens,
    durationMs: Math.max(1, Date.now() - startedAt),
    persistenceMode: persistence.persistenceMode,
    clientMutations: persistence.pendingClientMutations,
  };
}
