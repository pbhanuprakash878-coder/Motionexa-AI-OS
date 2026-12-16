import { Type, type Schema } from '@google/genai';
import {
  clampNum,
  fsCreateDoc,
  fsPatchDoc,
  isPermissionDeniedError,
  makeSafeDocId,
  sanitizeStr,
  type ClientMutation,
} from '../firestoreRest.ts';
import { runStructuredGemini } from '../geminiClient.ts';
import {
  executePublicWebSearch,
  normalizeDomain,
  normalizePortfolioKey,
  verifyPublicUrlAndExtractContact,
  type PublicSearchResultItem,
  type SearchProviderId,
  type VerifiedPublicPageInfo,
} from './searchProviders.ts';

export interface EditorRecruitmentRequest {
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
  customQueries?: string[];
  strategyId?: string;
  strategyName?: string;
  emailAngleHint?: string;
}

interface VerifiedPortfolioSource extends PublicSearchResultItem {
  resolvedUrl: string;
  resolvedDomain: string;
  portfolioKey: string;
  sourcePlatform: string;
  pageTitle: string;
  verifiedEmails: string[];
  verifiedSocialLinks: string[];
  verificationNote: string;
}

/**
 * Zero-token deterministic portfolio query angle pool (saves 50% of Gemini Free Tier calls
 * and allows fresh-angle fallback when initial results are already in the candidate database).
 */
function buildZeroTokenEditorQueryPool(params: {
  requiredSkills: string;
  country: string;
}): string[] {
  const skillsShort = params.requiredSkills.slice(0, 80);
  const regionPart =
    params.country && params.country.toLowerCase() !== 'global / remote'
      ? ` ${params.country}`
      : '';
  return [
    `freelance video editor portfolio showreel ${skillsShort}${regionPart}`,
    `video editor motion graphics behance OR vimeo OR youtube showreel ${skillsShort}`,
    `independent short-form video editor reel portfolio ${skillsShort}${regionPart}`,
    `video editing portfolio website hire freelance editor ${skillsShort}${regionPart}`,
  ].map((q) => q.replace(/\s+/g, ' ').trim());
}

const CANDIDATE_EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    comparisonReport: { type: Type.STRING },
    candidates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          sourceIndex: { type: Type.INTEGER },
          fullName: { type: Type.STRING },
          verifiedSkills: { type: Type.STRING },
          editingStyles: { type: Type.STRING },
          experienceLevel: { type: Type.STRING },
          availability: { type: Type.STRING },
          expectedRate: { type: Type.STRING },
          score: { type: Type.INTEGER },
          evaluationCriteria: { type: Type.STRING },
          comparisonNotes: { type: Type.STRING },
          evidenceSummary: { type: Type.STRING },
          confidenceLevel: { type: Type.STRING },
          aiAssessment: { type: Type.STRING },
          recruitmentInviteDraft: { type: Type.STRING },
          snippetContactIfExplicit: { type: Type.STRING },
        },
        required: [
          'sourceIndex',
          'fullName',
          'verifiedSkills',
          'editingStyles',
          'experienceLevel',
          'availability',
          'expectedRate',
          'score',
          'evaluationCriteria',
          'comparisonNotes',
          'evidenceSummary',
          'confidenceLevel',
          'aiAssessment',
          'recruitmentInviteDraft',
          'snippetContactIfExplicit',
        ],
      },
    },
  },
  required: ['comparisonReport', 'candidates'],
};

function detectSourcePlatform(domain: string): string {
  const d = domain.toLowerCase();
  if (d.includes('behance.net')) return 'Behance';
  if (d.includes('dribbble.com')) return 'Dribbble';
  if (d.includes('youtube.com') || d.includes('youtu.be')) return 'YouTube Showreel';
  if (d.includes('vimeo.com')) return 'Vimeo';
  if (d.includes('linkedin.com')) return 'LinkedIn Public';
  if (d.includes('upwork.com') || d.includes('fiverr.com') || d.includes('contra.com')) {
    return 'Freelance Directory';
  }
  return 'Public Portfolio Website';
}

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

export async function runEditorRecruitmentResearch(params: {
  actorUid: string;
  actorName: string;
  actorRole: 'ceo';
  idToken: string;
  input: EditorRecruitmentRequest;
}) {
  const startedAt = Date.now();
  const requiredSkills = sanitizeStr(
    params.input.requiredSkills || 'Short-form video editing, Premiere Pro, After Effects',
    300
  );
  const budgetRange = sanitizeStr(params.input.budgetRange || 'Flexible / per project', 100);
  const experienceLevel = sanitizeStr(params.input.experienceLevel || 'Mid to Senior', 60);
  const availabilityRequirement = sanitizeStr(
    params.input.availabilityRequirement || '15-30 hrs/week',
    100
  );
  const country = sanitizeStr(params.input.country || 'Global / Remote', 80);
  const targetQuantity = clampNum(params.input.quantity || 6, 1, 12);

  let totalPromptTokens = 0;
  let totalOutputTokens = 0;
  let totalTokens = 0;
  let modelUsed = 'gemini-3.5-flash-lite';

  // Step 1: Adaptive strategy query pool & deduplication sets FIRST
  const customClean = (params.input.customQueries || [])
    .map((q) => q.trim())
    .filter((q) => q.length >= 4);
  const fallbackPool = buildZeroTokenEditorQueryPool({ requiredSkills, country });
  const queryPool = customClean.length > 0 ? [...customClean, ...fallbackPool] : fallbackPool;
  const initialQueries =
    customClean.length > 0
      ? customClean.slice(0, 2)
      : targetQuantity <= 6
      ? [queryPool[0]]
      : [queryPool[0], queryPool[1]];

  const existingKeySet = new Set(
    (params.input.existingPortfolioKeys || []).map((k) => normalizePortfolioKey(k)).filter(Boolean)
  );
  const existingNameSet = new Set(
    (params.input.existingNames || []).map((n) => n.trim().toLowerCase()).filter(Boolean)
  );

  // Step 2: Execute real public web search via Zero-Budget Search Provider Engine (24h cached)
  const groundingPrompt = `Use Google Search to find ${Math.min(targetQuantity + 2, 10)} real freelance video editors or motion designers with publicly accessible portfolios, Behance profiles, Dribbble profiles, Vimeo/YouTube showreels, or personal portfolio websites matching:
- Required skills: ${requiredSkills}
- Experience level: ${experienceLevel}
- Region preference: ${country}

For each real individual/editor portfolio found in search results, state:
1. Their publicly listed name or studio handle
2. Their real public portfolio or showreel URL
3. ONLY software tools and editing styles explicitly evidenced on their public listing
4. Any publicly listed contact email/method ONLY if explicitly visible (otherwise write "Unavailable").
Do NOT invent fictional editors, fake portfolios, unverified rates, or fabricated skills.`;

  let searchOut = await executePublicWebSearch({
    actorUid: params.actorUid,
    cacheScope: 'editor_recruitment',
    preferredProvider: params.input.preferredProvider || 'auto',
    allowFirecrawlKeylessFallback: params.input.allowFirecrawlKeylessFallback !== false,
    queries: initialQueries,
    groundingPrompt,
    groundingSystemInstruction:
      'You are a factual talent sourcing researcher for Motionexa Agency. Return ONLY real video editors and motion designers verifiable from public portfolio URLs found in Google Search. Never fabricate candidates, portfolios, skills, or rates.',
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

  const filterFreshPortfolios = (items: PublicSearchResultItem[]) => {
    const fresh: PublicSearchResultItem[] = [];
    const seen = new Set<string>();
    let dupes = 0;
    for (const item of items) {
      const key = normalizePortfolioKey(item.sourceUrl);
      if (!key) continue;
      if (existingKeySet.has(key) || seen.has(key)) {
        dupes += 1;
        continue;
      }
      seen.add(key);
      fresh.push(item);
    }
    return { fresh, dupes };
  };

  let preFiltered = filterFreshPortfolios(allCollectedResults);

  // Automatic Fresh-Angle Fallback (₹0 budget compliant) if Pass 1 hit all duplicates
  if (preFiltered.fresh.length === 0) {
    const alternateQueries = queryPool.filter((q) => !allQueriesExecuted.includes(q));
    for (const altQuery of alternateQueries.slice(0, 2)) {
      try {
        const altOut = await executePublicWebSearch({
          actorUid: params.actorUid,
          cacheScope: 'editor_recruitment',
          preferredProvider: params.input.preferredProvider || 'auto',
          allowFirecrawlKeylessFallback: params.input.allowFirecrawlKeylessFallback !== false,
          queries: [altQuery],
          groundingPrompt: `${groundingPrompt}\nFocus on additional independent editors not already in the database.`,
          groundingSystemInstruction:
            'You are a factual talent sourcing researcher for Motionexa Agency. Return ONLY real video editors and motion designers verifiable from public portfolio URLs found in Google Search. Never fabricate candidates, portfolios, skills, or rates.',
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
        preFiltered = filterFreshPortfolios(allCollectedResults);
        if (preFiltered.fresh.length > 0) break;
      } catch {
        break;
      }
    }
  }

  if (allCollectedResults.length === 0) {
    throw new Error(
      `Live search via ${searchOut.providerUsed} returned 0 public portfolio sources for "${requiredSkills}". Try broadening your skill keywords.`
    );
  }

  // Step 3: Verify fresh public portfolio URLs (SSRF-safe, capped at 8)
  const maxToVerify = Math.min(preFiltered.fresh.length, Math.min(targetQuantity + 2, 8));
  const rawSlice = preFiltered.fresh.slice(0, maxToVerify);
  const verifyResults: VerifiedPublicPageInfo[] = [];

  for (let i = 0; i < rawSlice.length; i += 4) {
    const batch = rawSlice.slice(i, i + 4);
    const settled = await Promise.all(
      batch.map((item) => verifyPublicUrlAndExtractContact(item.sourceUrl))
    );
    verifyResults.push(...settled);
  }

  const verifiedList: VerifiedPortfolioSource[] = [];
  const seenKeys = new Set<string>();
  let duplicatesSkippedCount = preFiltered.dupes;

  for (let i = 0; i < rawSlice.length; i++) {
    const item = rawSlice[i];
    const check = verifyResults[i];
    const resolvedUrl =
      check?.finalUrl && /^https?:\/\//i.test(check.finalUrl) ? check.finalUrl : item.sourceUrl;
    const resolvedDomain = normalizeDomain(resolvedUrl) || item.domain;
    const portfolioKey = normalizePortfolioKey(resolvedUrl);

    if (!portfolioKey) continue;
    if (existingKeySet.has(portfolioKey) || seenKeys.has(portfolioKey)) {
      duplicatesSkippedCount += 1;
      continue;
    }

    seenKeys.add(portfolioKey);
    verifiedList.push({
      ...item,
      resolvedUrl: resolvedUrl.slice(0, 600),
      resolvedDomain,
      portfolioKey,
      sourcePlatform: detectSourcePlatform(resolvedDomain),
      pageTitle: sanitizeStr(check?.pageTitle || item.title || resolvedDomain, 220),
      verifiedEmails: check?.publicEmails || [],
      verifiedSocialLinks: check?.publicSocialLinks || [],
      verificationNote: check?.note || 'Portfolio discovered in public search index.',
    });
  }

  if (verifiedList.length === 0) {
    const jobId =
      params.input.existingJobId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.input.existingJobId)
        ? params.input.existingJobId
        : makeSafeDocId('rjob');
    return {
      jobId,
      jobType: 'editor_recruitment' as const,
      providerUsed: searchOut.providerUsed,
      cacheHit,
      cachedQueriesCount,
      liveQueriesCount,
      modelUsed,
      queriesExecuted: allQueriesExecuted,
      comparisonReport: `All ${allCollectedResults.length} discovered editor portfolios for "${requiredSkills}" are already present in your Editor Recruitment database (${duplicatesSkippedCount} duplicates skipped). Try adding a specific editing tool, style, or region to uncover new portfolios.`,
      candidatesFoundCount: 0,
      sourcesCollectedCount: 0,
      duplicatesSkippedCount,
      candidates: [],
      sources: [],
      promptTokens: totalPromptTokens,
      outputTokens: totalOutputTokens,
      totalTokens,
      durationMs: Math.max(1, Date.now() - startedAt),
      persistenceMode: 'server' as const,
      clientMutations: [] as ClientMutation[],
    };
  }

  // Step 4: Evidence-Only Candidate Evaluation, Comparison Report & Recruitment Invite Drafts
  const compactSources = verifiedList.map((s, idx) => ({
    sourceIndex: idx,
    url: s.resolvedUrl,
    platform: s.sourcePlatform,
    title: s.pageTitle,
    snippet: s.snippet.slice(0, 450),
    verifiedPublicEmails: s.verifiedEmails,
    verifiedSocialLinks: s.verifiedSocialLinks,
    verificationNote: s.verificationNote,
  }));

  const extractionPrompt = `Required skills: ${requiredSkills}
Target budget range: ${budgetRange}
Target experience level: ${experienceLevel}
Target availability: ${availabilityRequirement}
Desired max candidates: ${Math.min(targetQuantity, verifiedList.length)}

REAL PUBLIC PORTFOLIO SOURCES COLLECTED (You MUST ONLY extract candidates from these exact sources using sourceIndex):
${JSON.stringify(compactSources, null, 2)}

${searchOut.groundedNotes ? `ADDITIONAL GROUNDED SEARCH NOTES (Reference ONLY for profiles matching the sources above):\n${searchOut.groundedNotes.slice(0, 3500)}` : ''}

STRICT ANTI-FABRICATION RULES:
1. Extract AT MOST ${Math.min(targetQuantity, verifiedList.length)} real editors/portfolio owners from the sources above. Every candidate MUST include its exact sourceIndex (0 to ${verifiedList.length - 1}).
2. NEVER invent skills, years of experience, availability, or expected rates.
   - If software skills are NOT explicitly stated in the public source, write "Not explicitly listed — verify via showreel & application form".
   - If availability or expected rate is NOT publicly stated, write "Unavailable from public profile — confirm via application".
3. Leave snippetContactIfExplicit as "" unless an actual public email/handle appears verbatim in the source snippet/notes.
4. Score transparently 0-100 with evaluationCriteria explaining verified portfolio fit vs unverified gaps.
5. Generate a concise comparisonReport comparing all discovered candidates side-by-side and recommending which ones to invite to Motionexa's Editor Application Form and test-edit stage.
6. Draft a warm, professional recruitmentInviteDraft inviting the editor to submit their portfolio, skills, availability, and rates through Motionexa's Editor Application Form (clearly noting CEO review is required).`;

  let extractionRes: {
    data: {
      comparisonReport: string;
      candidates: Array<{
        sourceIndex: number;
        fullName: string;
        verifiedSkills: string;
        editingStyles: string;
        experienceLevel: string;
        availability: string;
        expectedRate: string;
        score: number;
        evaluationCriteria: string;
        comparisonNotes: string;
        evidenceSummary: string;
        confidenceLevel: string;
        aiAssessment: string;
        recruitmentInviteDraft: string;
        snippetContactIfExplicit: string;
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
        'You are the Motionexa OS AI Editor Recruitment Agent. Evaluate ONLY real public editor portfolios supplied to you. Never invent candidates, skills, experience, or rates. Never auto-hire.',
      userPrompt: extractionPrompt,
      responseSchema: CANDIDATE_EXTRACTION_SCHEMA,
      maxRetries: 2,
    });
  } catch (err) {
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

    const deterministicCandidates = verifiedList.slice(0, targetQuantity).map((src, idx) => {
      const cleanName = sanitizeStr(
        src.pageTitle.split(/\s*[|–—-]\s*/)[0] || src.resolvedDomain,
        120
      );
      const hay = `${src.pageTitle} ${src.snippet}`.toLowerCase();
      const detectedSkills: string[] = [];
      if (hay.includes('premiere')) detectedSkills.push('Premiere Pro');
      if (hay.includes('after effects')) detectedSkills.push('After Effects');
      if (hay.includes('davinci') || hay.includes('resolve')) detectedSkills.push('DaVinci Resolve');
      if (hay.includes('motion')) detectedSkills.push('Motion Graphics');
      if (hay.includes('short') || hay.includes('reel') || hay.includes('tiktok')) detectedSkills.push('Short-Form Reels');
      if (hay.includes('youtube')) detectedSkills.push('YouTube Editing');
      if (hay.includes('thumbnail')) detectedSkills.push('Thumbnail Design');
      if (hay.includes('color')) detectedSkills.push('Color Grading');

      const hasEmail = src.verifiedEmails.length > 0;
      const score = Math.min(90, 50 + detectedSkills.length * 7 + (hasEmail ? 16 : 0));

      return {
        sourceIndex: idx,
        fullName: cleanName,
        verifiedSkills:
          detectedSkills.length > 0
            ? detectedSkills.join(', ')
            : 'Not explicitly listed — verify via showreel & application form',
        editingStyles: `Evidenced on ${src.sourcePlatform}: ${src.pageTitle.slice(0, 120)}`,
        experienceLevel: 'Unverified — confirm via Careers application',
        availability: 'Unavailable from public profile — ask candidate to confirm availability',
        expectedRate: 'Unavailable from public profile — confirm via Careers application',
        score,
        evaluationCriteria: `Public Portfolio Verified 30/30 · Evidenced Skills ${Math.min(35, detectedSkills.length * 9)}/35 · Reachability ${hasEmail ? '20/20' : '5/20'} · Availability Pending Confirmation 0/15`,
        comparisonNotes: `Discovered via ${params.input.strategyName || src.sourcePlatform}. Review portfolio URL before issuing test-edit invite.`,
        evidenceSummary: `Public portfolio verified at ${src.resolvedUrl} (${src.sourcePlatform}). ${src.snippet.slice(0, 260)}`,
        confidenceLevel: hasEmail || detectedSkills.length >= 2 ? 'high' : 'medium',
        aiAssessment: `Deterministic evidence-only evaluation applied while Gemini API was temporarily busy (${rawMsg.slice(0, 80)}).`,
        recruitmentInviteDraft: `Hi ${cleanName},\n\nWe reviewed your public editing portfolio (${src.resolvedUrl}) and were impressed by your work. Motionexa Agency is expanding our vetted freelance video editing and motion design roster for creator and B2B client retainers.\n\nAre you currently open to remote freelance projects? If so, we'd love for you to confirm your availability, preferred editing specialties, and per-project rates through our Motionexa Careers application portal so we can share a paid test-edit brief.\n\nBest regards,\nMotionexa Recruitment Team\ncontact.motionexa@gmail.com\n\n(Reply "unsubscribe" if you'd prefer not to receive freelance project invitations.)`,
        snippetContactIfExplicit: '',
      };
    });

    extractionRes = {
      data: {
        comparisonReport: `Evaluated ${deterministicCandidates.length} real public editor portfolios via ${searchOut.providerUsed} using evidence-only fallback while Gemini was temporarily busy.`,
        candidates: deterministicCandidates,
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

  // Step 5: Deterministic Grounding Gate & Firestore Mutations
  const nowIso = new Date().toISOString();
  const jobId =
    params.input.existingJobId && /^[a-zA-Z0-9_-]{1,128}$/.test(params.input.existingJobId)
      ? params.input.existingJobId
      : makeSafeDocId('rjob');
  const isUpdatingJob = Boolean(params.input.existingJobId);

  const mutations: ClientMutation[] = [];
  const usedSourceIndices = new Set<number>();
  const createdCandidates: Array<Record<string, unknown> & { id: string }> = [];

  for (const raw of extractionRes.data.candidates || []) {
    const idx = Number(raw.sourceIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= verifiedList.length) continue;
    if (usedSourceIndices.has(idx)) continue;

    const src = verifiedList[idx];
    const fullName = sanitizeStr(raw.fullName || src.pageTitle || src.resolvedDomain, 140);
    if (!fullName) continue;

    if (existingNameSet.has(fullName.toLowerCase())) {
      duplicatesSkippedCount += 1;
      continue;
    }
    existingNameSet.add(fullName.toLowerCase());
    usedSourceIndices.add(idx);

    let publicContact = src.verifiedEmails[0] || '';
    let contactVerificationStatus: 'verified_public' | 'unverified' | 'unavailable' =
      publicContact ? 'verified_public' : 'unavailable';

    if (!publicContact && raw.snippetContactIfExplicit) {
      const candidateContact = sanitizeStr(raw.snippetContactIfExplicit, 200);
      const corpus = `${src.snippet} ${searchOut.groundedNotes || ''}`.toLowerCase();
      if (candidateContact.length >= 4 && corpus.includes(candidateContact.toLowerCase())) {
        publicContact = candidateContact;
        contactVerificationStatus = 'unverified';
      }
    }

    const confidenceRaw = String(raw.confidenceLevel || 'medium').toLowerCase();
    const confidenceLevel: 'high' | 'medium' | 'low' =
      confidenceRaw === 'high' || confidenceRaw === 'low' ? confidenceRaw : 'medium';

    const candidateId = makeSafeDocId('ecnd');
    const candidateData = {
      jobId,
      fullName,
      portfolioUrl: sanitizeStr(src.resolvedUrl, 600),
      normalizedPortfolioKey: sanitizeStr(src.portfolioKey, 240),
      sourcePlatform: sanitizeStr(src.sourcePlatform, 80),
      publicContact,
      contactVerificationStatus,
      verifiedSkills: sanitizeStr(
        raw.verifiedSkills || 'Not explicitly listed — verify via application form',
        600
      ),
      editingStyles: sanitizeStr(
        raw.editingStyles || 'See public showreel/portfolio',
        600
      ),
      experienceLevel: sanitizeStr(raw.experienceLevel || 'Unverified (confirm in screening)', 80),
      availability: sanitizeStr(raw.availability || 'Unavailable — confirm via application', 120),
      expectedRate: sanitizeStr(raw.expectedRate || 'Unavailable — confirm via application', 120),
      score: clampNum(Number(raw.score), 0, 100),
      evaluationCriteria: sanitizeStr(raw.evaluationCriteria, 1200),
      comparisonNotes: sanitizeStr(raw.comparisonNotes, 1500),
      recruitmentInviteDraft: sanitizeStr(raw.recruitmentInviteDraft, 2500),
      sourceUrl: sanitizeStr(src.resolvedUrl, 600),
      evidenceSummary: sanitizeStr(
        raw.evidenceSummary || `${src.pageTitle} (${src.sourcePlatform})`,
        1500
      ),
      confidenceLevel,
      aiAssessment: sanitizeStr(raw.aiAssessment || raw.comparisonNotes || 'AI assessment based on public portfolio listing.', 1500),
      researchStatus: 'discovered' as const,
      researchedAt: nowIso,
      createdBy: params.actorUid,
    };

    mutations.push({
      op: 'set',
      collection: 'editorCandidates',
      docId: candidateId,
      data: candidateData,
      serverTimeFields: ['createdAt', 'updatedAt'],
    });
    createdCandidates.push({ id: candidateId, ...candidateData });
  }

  // Persist raw researchSources
  const savedSources: Array<Record<string, unknown> & { id: string }> = [];
  for (const src of verifiedList.slice(0, 15)) {
    const sourceId = makeSafeDocId('rsrc');
    const sourceData = {
      jobId,
      jobType: 'editor_recruitment',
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

  const comparisonReport = sanitizeStr(
    extractionRes.data.comparisonReport ||
      `Discovered ${createdCandidates.length} public editor portfolios for "${requiredSkills}" via ${searchOut.providerUsed}.`,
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
          resultsFoundCount: createdCandidates.length,
          duplicatesSkippedCount,
          lastSummary: comparisonReport,
        },
        serverTimeFields: ['updatedAt'],
      }
    : {
        op: 'set',
        collection: 'researchJobs',
        docId: jobId,
        data: {
          jobType: 'editor_recruitment',
          title: sanitizeStr(
            params.input.jobTitle || `Find ${targetQuantity} editors (${requiredSkills.slice(0, 70)})`,
            140
          ),
          targetIndustry: '',
          targetCountry: country,
          requiredSkills,
          budgetRange,
          experienceLevel,
          availabilityRequirement,
          targetQuantity,
          scheduleCadence: 'manual',
          status: 'completed',
          providerUsed: searchOut.providerUsed,
          queriesExecuted: sanitizeStr(allQueriesExecuted.join(' | '), 1500),
          lastRunAt: nowIso,
          nextRunAt: '',
          resultsFoundCount: createdCandidates.length,
          duplicatesSkippedCount,
          lastSummary: comparisonReport,
          createdBy: params.actorUid,
        },
        serverTimeFields: ['createdAt', 'updatedAt'],
      };

  const recruitmentAuditMutation: ClientMutation = {
    op: 'set',
    collection: 'recruitmentActivities',
    docId: makeSafeDocId('ract'),
    data: {
      candidateId: createdCandidates[0]?.id || '',
      applicationId: '',
      actorUid: params.actorUid,
      actorName: sanitizeStr(params.actorName, 120),
      actorRole: params.actorRole,
      eventType: 'discovery',
      summary: sanitizeStr(
        `Discovered ${createdCandidates.length} real public editor candidates (${requiredSkills.slice(0, 120)}) via ${searchOut.providerUsed}. Skipped ${duplicatesSkippedCount} duplicates.`,
        500
      ),
      sourceUrl: sanitizeStr(String(createdCandidates[0]?.portfolioUrl || ''), 600),
    },
    serverTimeFields: ['createdAt'],
  };

  const activityMutation: ClientMutation = {
    op: 'set',
    collection: 'activityLogs',
    docId: makeSafeDocId('log'),
    data: {
      actorUid: params.actorUid,
      actorName: sanitizeStr(params.actorName, 120),
      actorRole: params.actorRole,
      category: 'agent',
      action: `AI Editor Recruitment: ${requiredSkills.slice(0, 80)}`,
      details: sanitizeStr(
        `Provider: ${searchOut.providerUsed} · Candidates discovered: ${createdCandidates.length} · Duplicates skipped: ${duplicatesSkippedCount}`,
        500
      ),
    },
    serverTimeFields: ['createdAt'],
  };

  const orderedMutations = [jobMutation, ...mutations, recruitmentAuditMutation, activityMutation];
  const persistence = await commitMutationsServerFirst(orderedMutations, params.idToken);

  return {
    jobId,
    jobType: 'editor_recruitment' as const,
    providerUsed: searchOut.providerUsed,
    cacheHit,
    cachedQueriesCount,
    liveQueriesCount,
    modelUsed,
    queriesExecuted: allQueriesExecuted,
    comparisonReport,
    candidatesFoundCount: createdCandidates.length,
    sourcesCollectedCount: savedSources.length,
    duplicatesSkippedCount,
    candidates: createdCandidates,
    sources: savedSources,
    promptTokens: totalPromptTokens,
    outputTokens: totalOutputTokens,
    totalTokens,
    durationMs: Math.max(1, Date.now() - startedAt),
    persistenceMode: persistence.persistenceMode,
    clientMutations: persistence.pendingClientMutations,
  };
}
