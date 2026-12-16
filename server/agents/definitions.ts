import { Type } from '@google/genai';
import {
  VALID_DOC_ID_REGEX,
  clampNum,
  makeSafeDocId,
  sanitizeStr,
} from '../firestoreRest.ts';
import { runStructuredGemini } from '../geminiClient.ts';

export type AgentSlug =
  | 'sales'
  | 'client_management'
  | 'editor_hiring'
  | 'project_management'
  | 'notifications'
  | 'ceo_assistant';

export type UserRole = 'ceo' | 'operations' | 'editor' | 'client';

export interface WorkspaceContextSnapshot {
  agentControl?: {
    status?: string;
    tasksCompleted?: number;
  };
  leads?: Array<Record<string, unknown> & { id: string }>;
  clients?: Array<Record<string, unknown> & { id: string }>;
  projects?: Array<Record<string, unknown> & { id: string }>;
  inquiries?: Array<Record<string, unknown> & { id: string }>;
  approvals?: Array<Record<string, unknown> & { id: string }>;
  settings?: Record<string, unknown> | null;
  editors?: Array<{ uid: string; displayName: string; role?: string; status?: string }>;
}

export interface AgentRunContext {
  requestId: string;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  idToken: string;
  action: string;
  payload: Record<string, unknown>;
  workspaceContext?: WorkspaceContextSnapshot;
  getDoc: <T extends Record<string, unknown>>(
    collection: string,
    docId: string,
    fallback?: (T & { id: string }) | null
  ) => Promise<(T & { id: string }) | null>;
  listCollection: <T extends Record<string, unknown>>(
    collection: string,
    pageSize?: number,
    fallback?: Array<T & { id: string }>
  ) => Promise<Array<T & { id: string }>>;
  createDoc: (
    collection: string,
    docId: string,
    fieldsObj: Record<string, unknown>,
    serverTimeFields: string[]
  ) => Promise<'server' | 'client_sdk_commit'>;
  patchDoc: (
    collection: string,
    docId: string,
    fieldsObj: Record<string, unknown>,
    serverTimeFields: string[]
  ) => Promise<'server' | 'client_sdk_commit'>;
}

export interface AgentExecutionOutcome {
  status: 'completed' | 'awaiting_approval';
  inputSummary: string;
  outputSummary: string;
  structuredResult: Record<string, unknown>;
  createdApprovalIds: string[];
  modelUsed: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  attempts: number;
}

export interface AgentDefinition {
  slug: AgentSlug;
  name: string;
  allowedRoles: UserRole[];
  defaultAction: string;
  availableActions: Array<{ id: string; label: string; description: string }>;
  systemInstruction: string;
  execute: (ctx: AgentRunContext) => Promise<AgentExecutionOutcome>;
}

async function createPendingApproval(
  ctx: AgentRunContext,
  params: {
    agentSlug: AgentSlug;
    actionType:
      | 'send_email_outreach'
      | 'send_instagram_dm'
      | 'approve_editor_hire'
      | 'assign_editor'
      | 'create_client_quote'
      | 'release_editor_payout'
      | 'release_final_files'
      | 'send_notification_alert';
    title: string;
    summary: string;
    targetCollection: 'leads' | 'clients' | 'projects' | 'inquiries' | 'notifications' | 'users';
    targetId: string;
    payloadPreview: string;
  }
): Promise<string> {
  const approvalId = makeSafeDocId('apr');
  await ctx.createDoc(
    'agentApprovals',
    approvalId,
    {
      agentSlug: params.agentSlug,
      actionType: params.actionType,
      title: sanitizeStr(params.title, 160) || 'CEO Approval Required',
      summary: sanitizeStr(params.summary, 1500) || 'Review AI recommendation before execution.',
      targetCollection: params.targetCollection,
      targetId: sanitizeStr(params.targetId, 128).replace(/[^a-zA-Z0-9_-]/g, '') || 'pending',
      payloadPreview: sanitizeStr(params.payloadPreview, 3000),
      status: 'pending',
      decisionNote: '',
      requestedByUid: ctx.uid,
      decidedByUid: 'pending',
    },
    ['createdAt', 'updatedAt']
  );
  return approvalId;
}

// ============================================================================
// AGENT 1: AI SALES AGENT
// ============================================================================

export const salesAgentDefinition: AgentDefinition = {
  slug: 'sales',
  name: 'AI Sales Agent',
  allowedRoles: ['ceo'],
  defaultAction: 'research_and_draft_lead',
  availableActions: [
    {
      id: 'research_and_draft_lead',
      label: 'Evaluate Lead & Draft Outreach',
      description:
        'Evaluates an approved prospect record, scores video editing fit (0-100), saves compliant Email & Instagram DM drafts, and queues CEO approval.',
    },
    {
      id: 'audit_followups',
      label: 'Audit Follow-Up Pipeline',
      description:
        'Scans all CRM leads, skips unsubscribed contacts, and prioritizes overdue or upcoming follow-ups.',
    },
  ],
  systemInstruction: `You are the AI Sales Agent for Motionexa Agency (premium video editing, short-form Reels/Shorts, long-form YouTube/documentaries, graphic design, and content repurposing).
Rules:
1. Only evaluate the approved prospect details supplied in the prompt. Never fabricate external metrics or claim you scraped private accounts.
2. Score lead fit realistically from 0 to 100 based on content opportunity and clarity of brand info.
3. Write concise, non-spammy, personalized outreach drafts.
4. Every email body MUST end with a clear opt-out line (e.g., "Reply 'unsubscribe' if you prefer not to hear from Motionexa Agency.").
5. Instagram DMs must be brief, conversational, and compliant with official Meta messaging rules (never bulk/spam language).
6. Never claim a message has already been sent.`,
  async execute(ctx) {
    if (ctx.action === 'audit_followups') {
      const leads = await ctx.listCollection<Record<string, unknown>>(
        'leads',
        100,
        ctx.workspaceContext?.leads
      );
      const todayIso = new Date().toISOString().slice(0, 10);
      const compactLeads = leads.map((l) => ({
        id: l.id,
        brandName: l.brandName,
        outreachStatus: l.outreachStatus,
        leadScore: l.leadScore,
        unsubscribed: l.unsubscribed,
        lastContactDate: l.lastContactDate,
        nextFollowUpDate: l.nextFollowUpDate,
        businessEmail: l.businessEmail,
      }));

      const gemini = await runStructuredGemini<{
        summary: string;
        priorityFollowUps: Array<{
          brandName: string;
          recommendedAction: string;
          suggestedDate: string;
          reason: string;
        }>;
        skippedUnsubscribedCount: number;
      }>({
        systemInstruction: this.systemInstruction,
        userPrompt: `Today is ${todayIso}. Audit these ${compactLeads.length} real CRM leads for Motionexa Agency and recommend prioritized follow-ups. Strictly exclude any lead with unsubscribed=true.\n\nLeads JSON:\n${JSON.stringify(compactLeads)}`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            skippedUnsubscribedCount: { type: Type.INTEGER },
            priorityFollowUps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  brandName: { type: Type.STRING },
                  recommendedAction: { type: Type.STRING },
                  suggestedDate: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ['brandName', 'recommendedAction', 'suggestedDate', 'reason'],
              },
            },
          },
          required: ['summary', 'skippedUnsubscribedCount', 'priorityFollowUps'],
        },
      });

      return {
        status: 'completed',
        inputSummary: `Audited ${leads.length} real leads in Firestore CRM on ${todayIso}`,
        outputSummary: sanitizeStr(gemini.data.summary, 2800),
        structuredResult: gemini.data as unknown as Record<string, unknown>,
        createdApprovalIds: [],
        modelUsed: gemini.modelUsed,
        promptTokens: gemini.promptTokens,
        outputTokens: gemini.outputTokens,
        totalTokens: gemini.totalTokens,
        durationMs: gemini.durationMs,
        attempts: gemini.attempts,
      };
    }

    // Default: research_and_draft_lead
    const leadId = sanitizeStr(ctx.payload.leadId, 128);
    let existingLead: (Record<string, unknown> & { id: string }) | null = null;
    if (leadId) {
      if (!VALID_DOC_ID_REGEX.test(leadId)) {
        throw new Error('Invalid leadId format. Document IDs must be alphanumeric, hyphen, or underscore.');
      }
      const fallbackLead = ctx.workspaceContext?.leads?.find((l) => l.id === leadId) || null;
      existingLead = await ctx.getDoc<Record<string, unknown>>('leads', leadId, fallbackLead);
      if (!existingLead) {
        throw new Error(`Lead ${leadId} was not found in Firestore.`);
      }
      if (existingLead.unsubscribed === true) {
        throw new Error(`Lead "${existingLead.brandName}" is marked unsubscribed. Outreach drafting is blocked.`);
      }
    }

    const prospect = {
      brandName: sanitizeStr(ctx.payload.brandName ?? existingLead?.brandName, 140),
      website: sanitizeStr(ctx.payload.website ?? existingLead?.website, 300),
      instagramUrl: sanitizeStr(ctx.payload.instagramUrl ?? existingLead?.instagramUrl, 300),
      businessEmail: sanitizeStr(ctx.payload.businessEmail ?? existingLead?.businessEmail, 200),
      industry: sanitizeStr(ctx.payload.industry ?? existingLead?.industry, 100),
      contactName: sanitizeStr(ctx.payload.contactName ?? existingLead?.contactName, 120),
      notes: sanitizeStr(ctx.payload.notes ?? existingLead?.researchNotes, 1500),
    };

    if (!prospect.brandName) {
      throw new Error('Select an existing lead or provide a Brand Name to run the AI Sales Agent.');
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const gemini = await runStructuredGemini<{
      leadScore: number;
      researchNotes: string;
      recommendedChannel: 'email' | 'instagram' | 'both' | 'none';
      nextFollowUpDate: string;
      draftEmailSubject: string;
      draftEmailBody: string;
      draftInstagramDm: string;
      summary: string;
    }>({
      systemInstruction: this.systemInstruction,
      userPrompt: `Today is ${todayIso}. Evaluate this approved prospect for Motionexa Agency and generate structured research notes, a calibrated fit score (0-100), next follow-up date (YYYY-MM-DD, 3-5 days ahead), a personalized compliant outreach email (with opt-out line), and a short compliant Instagram DM draft.\n\nProspect:\n${JSON.stringify(prospect)}`,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          leadScore: { type: Type.INTEGER },
          researchNotes: { type: Type.STRING },
          recommendedChannel: { type: Type.STRING, enum: ['email', 'instagram', 'both', 'none'] },
          nextFollowUpDate: { type: Type.STRING },
          draftEmailSubject: { type: Type.STRING },
          draftEmailBody: { type: Type.STRING },
          draftInstagramDm: { type: Type.STRING },
          summary: { type: Type.STRING },
        },
        required: [
          'leadScore',
          'researchNotes',
          'recommendedChannel',
          'nextFollowUpDate',
          'draftEmailSubject',
          'draftEmailBody',
          'draftInstagramDm',
          'summary',
        ],
      },
    });

    const cleanScore = clampNum(gemini.data.leadScore, 0, 100);
    const cleanChannel = ['email', 'instagram', 'both', 'none'].includes(gemini.data.recommendedChannel)
      ? gemini.data.recommendedChannel
      : 'email';

    let savedLeadId = existingLead?.id || '';
    if (existingLead) {
      await ctx.patchDoc(
        'leads',
        existingLead.id,
        {
          leadScore: cleanScore,
          researchNotes: sanitizeStr(gemini.data.researchNotes, 2000),
          outreachStatus: 'MESSAGE READY',
          outreachChannel: cleanChannel,
          draftEmailSubject: sanitizeStr(gemini.data.draftEmailSubject, 200),
          draftEmailBody: sanitizeStr(gemini.data.draftEmailBody, 3000),
          draftInstagramDm: sanitizeStr(gemini.data.draftInstagramDm, 1500),
          nextFollowUpDate: sanitizeStr(gemini.data.nextFollowUpDate, 40),
        },
        ['updatedAt']
      );
    } else {
      savedLeadId = makeSafeDocId('lead');
      await ctx.createDoc(
        'leads',
        savedLeadId,
        {
          brandName: prospect.brandName,
          website: prospect.website,
          instagramUrl: prospect.instagramUrl,
          businessEmail: prospect.businessEmail,
          industry: prospect.industry,
          contactName: prospect.contactName,
          leadScore: cleanScore,
          researchNotes: sanitizeStr(gemini.data.researchNotes, 2000),
          outreachStatus: 'MESSAGE READY',
          outreachChannel: cleanChannel,
          draftEmailSubject: sanitizeStr(gemini.data.draftEmailSubject, 200),
          draftEmailBody: sanitizeStr(gemini.data.draftEmailBody, 3000),
          draftInstagramDm: sanitizeStr(gemini.data.draftInstagramDm, 1500),
          unsubscribed: false,
          lastContactDate: '',
          nextFollowUpDate: sanitizeStr(gemini.data.nextFollowUpDate, 40),
          createdBy: ctx.uid,
        },
        ['createdAt', 'updatedAt']
      );
    }

    const approvalIds: string[] = [];
    if (prospect.businessEmail && (cleanChannel === 'email' || cleanChannel === 'both')) {
      const id = await createPendingApproval(ctx, {
        agentSlug: 'sales',
        actionType: 'send_email_outreach',
        title: `Approve Outreach Email to ${prospect.brandName}`,
        summary: `Lead score ${cleanScore}/100. Requires CEO approval before sending to ${prospect.businessEmail}.`,
        targetCollection: 'leads',
        targetId: savedLeadId,
        payloadPreview: `To: ${prospect.businessEmail}\nSubject: ${gemini.data.draftEmailSubject}\n\n${gemini.data.draftEmailBody}`,
      });
      approvalIds.push(id);
    }
    if (prospect.instagramUrl && (cleanChannel === 'instagram' || cleanChannel === 'both')) {
      const id = await createPendingApproval(ctx, {
        agentSlug: 'sales',
        actionType: 'send_instagram_dm',
        title: `Approve Instagram DM for ${prospect.brandName}`,
        summary: `Prepared compliant 1:1 DM draft for ${prospect.instagramUrl}. Dispatches only via Official Meta API after CEO approval.`,
        targetCollection: 'leads',
        targetId: savedLeadId,
        payloadPreview: gemini.data.draftInstagramDm,
      });
      approvalIds.push(id);
    }

    return {
      status: approvalIds.length > 0 ? 'awaiting_approval' : 'completed',
      inputSummary: `Prospect: ${prospect.brandName} (${prospect.industry || 'General'})`,
      outputSummary: sanitizeStr(
        `${gemini.data.summary} Saved lead ${savedLeadId} as MESSAGE READY (Score ${cleanScore}/100).`,
        2800
      ),
      structuredResult: {
        leadId: savedLeadId,
        ...gemini.data,
        leadScore: cleanScore,
        approvalIds,
      },
      createdApprovalIds: approvalIds,
      modelUsed: gemini.modelUsed,
      promptTokens: gemini.promptTokens,
      outputTokens: gemini.outputTokens,
      totalTokens: gemini.totalTokens,
      durationMs: gemini.durationMs,
      attempts: gemini.attempts,
    };
  },
};

// ============================================================================
// AGENT 2: AI CLIENT MANAGEMENT AGENT
// ============================================================================

export const clientManagementAgentDefinition: AgentDefinition = {
  slug: 'client_management',
  name: 'AI Client Management Agent',
  allowedRoles: ['ceo', 'client'],
  defaultAction: 'triage_inquiry_and_quote',
  availableActions: [
    {
      id: 'triage_inquiry_and_quote',
      label: 'Prepare Quotation & Onboarding Plan',
      description:
        'Analyzes a website inquiry or client brief, flags missing requirements, generates a structured quotation estimate, and drafts an onboarding response.',
    },
  ],
  systemInstruction: `You are the AI Client Management Agent for Motionexa Agency.
Services offered: Short-Form Content Editing (Reels/Shorts/TikTok), Long-Form Video Editing (YouTube/Documentaries), Video Editing, Graphic Design (thumbnails/carousels), Content Repurposing, and Full Retainers.
Rules:
1. Collect and verify all key brief fields: editing style, reference videos, raw footage links, number of videos, duration, and target deadline.
2. Provide a transparent, itemized quotation estimate with clear assumptions and revision limits.
3. Never promise unapproved discounts or claim an onboarding email was already sent.
4. Keep tone premium, clear, and helpful.`,
  async execute(ctx) {
    const inquiryId = sanitizeStr(ctx.payload.inquiryId, 128);
    let inquiryDoc: (Record<string, unknown> & { id: string }) | null = null;

    if (inquiryId && ctx.role === 'ceo') {
      if (!VALID_DOC_ID_REGEX.test(inquiryId)) {
        throw new Error('Invalid inquiryId format. Document IDs must be alphanumeric, hyphen, or underscore.');
      }
      const fallbackInq = ctx.workspaceContext?.inquiries?.find((i) => i.id === inquiryId) || null;
      inquiryDoc = await ctx.getDoc<Record<string, unknown>>('inquiries', inquiryId, fallbackInq);
      if (!inquiryDoc) {
        throw new Error(`Inquiry ${inquiryId} was not found.`);
      }
    }

    let settingsDoc: Record<string, unknown> | null = null;
    if (ctx.role === 'ceo') {
      const fallbackSettings = ctx.workspaceContext?.settings
        ? ({ id: 'general', ...ctx.workspaceContext.settings } as Record<string, unknown> & { id: string })
        : null;
      settingsDoc = await ctx.getDoc<Record<string, unknown>>(
        'companySettings',
        'general',
        fallbackSettings
      );
    }

    const currency = sanitizeStr(settingsDoc?.currency || 'USD', 10);
    const defaultRevisions = clampNum(settingsDoc?.defaultRevisionLimit ?? 2, 1, 20);
    const defaultTurnaround = clampNum(settingsDoc?.defaultTurnaroundDays ?? 5, 1, 60);

    const brief = {
      clientName: sanitizeStr(ctx.payload.clientName ?? inquiryDoc?.fullName ?? ctx.displayName, 120),
      email: sanitizeStr(ctx.payload.email ?? inquiryDoc?.email ?? ctx.email, 200),
      company: sanitizeStr(ctx.payload.company ?? inquiryDoc?.companyOrPortfolio, 140),
      serviceRequested: sanitizeStr(
        ctx.payload.serviceRequested ?? inquiryDoc?.serviceOrRole ?? 'Short-Form Content',
        80
      ),
      numberOfVideos: clampNum(ctx.payload.numberOfVideos ?? 4, 1, 500),
      videoDuration: sanitizeStr(ctx.payload.videoDuration ?? '30-60s', 80),
      editingRequirements: sanitizeStr(ctx.payload.editingRequirements ?? inquiryDoc?.message, 2000),
      referenceLinks: sanitizeStr(ctx.payload.referenceLinks, 1000),
      rawFootageLinks: sanitizeStr(ctx.payload.rawFootageLinks, 1000),
      deadline: sanitizeStr(ctx.payload.deadline, 40),
      question: sanitizeStr(ctx.payload.question, 1000),
    };

    if (!brief.editingRequirements && !brief.question) {
      throw new Error('Select a project inquiry or enter client project requirements/questions.');
    }

    const gemini = await runStructuredGemini<{
      clientReplyDraft: string;
      recommendedService: string;
      estimatedPrice: number;
      currency: string;
      recommendedRevisions: number;
      estimatedTurnaroundDays: number;
      missingInformationQuestions: string[];
      onboardingChecklist: string[];
      summary: string;
    }>({
      systemInstruction: this.systemInstruction,
      userPrompt: `Agency defaults: currency=${currency}, defaultRevisions=${defaultRevisions}, defaultTurnaroundDays=${defaultTurnaround}.\n\nAnalyze this client brief/inquiry and return a structured quotation proposal, clarifying questions for any missing details (editing style, references, raw footage links, deadline), an onboarding checklist, and a polished reply draft:\n${JSON.stringify(brief)}`,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          clientReplyDraft: { type: Type.STRING },
          recommendedService: { type: Type.STRING },
          estimatedPrice: { type: Type.NUMBER },
          currency: { type: Type.STRING },
          recommendedRevisions: { type: Type.INTEGER },
          estimatedTurnaroundDays: { type: Type.INTEGER },
          missingInformationQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          onboardingChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
          summary: { type: Type.STRING },
        },
        required: [
          'clientReplyDraft',
          'recommendedService',
          'estimatedPrice',
          'currency',
          'recommendedRevisions',
          'estimatedTurnaroundDays',
          'missingInformationQuestions',
          'onboardingChecklist',
          'summary',
        ],
      },
    });

    const approvalIds: string[] = [];
    if (ctx.role === 'ceo') {
      const targetId = inquiryDoc?.id || makeSafeDocId('quote');
      const aprId = await createPendingApproval(ctx, {
        agentSlug: 'client_management',
        actionType: 'create_client_quote',
        title: `Approve Quotation for ${brief.company || brief.clientName} (${gemini.data.currency} ${gemini.data.estimatedPrice})`,
        summary: `${gemini.data.summary} Revisions: ${gemini.data.recommendedRevisions}, Turnaround: ${gemini.data.estimatedTurnaroundDays} days.`,
        targetCollection: inquiryDoc ? 'inquiries' : 'clients',
        targetId,
        payloadPreview: JSON.stringify(
          {
            clientName: brief.clientName,
            email: brief.email,
            company: brief.company || brief.clientName,
            serviceRequested: gemini.data.recommendedService,
            numberOfVideos: brief.numberOfVideos,
            videoDuration: brief.videoDuration,
            agreedPrice: gemini.data.estimatedPrice,
            revisionLimit: gemini.data.recommendedRevisions,
            deadline: brief.deadline,
            editingRequirements: brief.editingRequirements,
            referenceLinks: brief.referenceLinks,
          },
          null,
          2
        ),
      });
      approvalIds.push(aprId);
    }

    return {
      status: approvalIds.length > 0 ? 'awaiting_approval' : 'completed',
      inputSummary: `Client brief: ${brief.company || brief.clientName} · ${brief.serviceRequested}`,
      outputSummary: sanitizeStr(gemini.data.summary, 2800),
      structuredResult: {
        ...gemini.data,
        approvalIds,
      },
      createdApprovalIds: approvalIds,
      modelUsed: gemini.modelUsed,
      promptTokens: gemini.promptTokens,
      outputTokens: gemini.outputTokens,
      totalTokens: gemini.totalTokens,
      durationMs: gemini.durationMs,
      attempts: gemini.attempts,
    };
  },
};

// ============================================================================
// AGENT 3: AI EDITOR HIRING AGENT
// ============================================================================

export const editorHiringAgentDefinition: AgentDefinition = {
  slug: 'editor_hiring',
  name: 'AI Editor Hiring Agent',
  allowedRoles: ['ceo'],
  defaultAction: 'evaluate_applicant',
  availableActions: [
    {
      id: 'evaluate_applicant',
      label: 'Evaluate Editor Application',
      description:
        'Scores an editor applicant from Careers submissions, prepares a test-edit brief, and queues a CEO hiring recommendation.',
    },
  ],
  systemInstruction: `You are the AI Editor Hiring Agent for Motionexa Agency.
Rules:
1. Evaluate applicants fairly on editing discipline alignment, software stack, portfolio clarity, availability, and commercial rate fit.
2. You cannot view private video files directly unless described, so explicitly include concrete showreel review criteria the CEO should verify manually.
3. Produce a practical sample test-edit task tailored to their specialty.
4. NEVER auto-hire or promise employment; final hiring decisions always require CEO approval.`,
  async execute(ctx) {
    const inquiryId = sanitizeStr(ctx.payload.inquiryId, 128);
    let appDoc: (Record<string, unknown> & { id: string }) | null = null;
    if (inquiryId) {
      if (!VALID_DOC_ID_REGEX.test(inquiryId)) {
        throw new Error('Invalid inquiryId format. Document IDs must be alphanumeric, hyphen, or underscore.');
      }
      const fallbackApp = ctx.workspaceContext?.inquiries?.find((i) => i.id === inquiryId) || null;
      appDoc = await ctx.getDoc<Record<string, unknown>>('inquiries', inquiryId, fallbackApp);
      if (!appDoc) {
        throw new Error(`Editor application ${inquiryId} was not found.`);
      }
    }

    const applicant = {
      fullName: sanitizeStr(ctx.payload.fullName ?? appDoc?.fullName, 120),
      email: sanitizeStr(ctx.payload.email ?? appDoc?.email, 200),
      portfolioUrl: sanitizeStr(ctx.payload.portfolioUrl ?? appDoc?.companyOrPortfolio, 300),
      specialty: sanitizeStr(ctx.payload.specialty ?? appDoc?.serviceOrRole ?? 'Short-Form Video Editor', 120),
      experience: sanitizeStr(ctx.payload.experience ?? appDoc?.message, 2000),
    };

    if (!applicant.fullName || !applicant.experience) {
      throw new Error('Select a Careers application or provide applicant name and experience notes.');
    }

    const gemini = await runStructuredGemini<{
      candidateScore: number;
      recommendation: 'shortlist' | 'send_test_task' | 'hold' | 'decline';
      strengths: string[];
      risksAndQuestions: string[];
      manualPortfolioChecks: string[];
      suggestedTestTask: string;
      summary: string;
    }>({
      systemInstruction: this.systemInstruction,
      userPrompt: `Evaluate this Motionexa Agency editor candidate and provide a structured hiring evaluation and test-edit task for CEO review:\n${JSON.stringify(applicant)}`,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          candidateScore: { type: Type.INTEGER },
          recommendation: { type: Type.STRING, enum: ['shortlist', 'send_test_task', 'hold', 'decline'] },
          strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
          risksAndQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          manualPortfolioChecks: { type: Type.ARRAY, items: { type: Type.STRING } },
          suggestedTestTask: { type: Type.STRING },
          summary: { type: Type.STRING },
        },
        required: [
          'candidateScore',
          'recommendation',
          'strengths',
          'risksAndQuestions',
          'manualPortfolioChecks',
          'suggestedTestTask',
          'summary',
        ],
      },
    });

    const cleanScore = clampNum(gemini.data.candidateScore, 0, 100);
    const targetId = appDoc?.id || makeSafeDocId('cand');
    const approvalId = await createPendingApproval(ctx, {
      agentSlug: 'editor_hiring',
      actionType: 'approve_editor_hire',
      title: `Hiring Decision: ${applicant.fullName} (${gemini.data.recommendation.toUpperCase()} · ${cleanScore}/100)`,
      summary: `${gemini.data.summary} Portfolio: ${applicant.portfolioUrl || 'Not provided'}`,
      targetCollection: 'inquiries',
      targetId,
      payloadPreview: `Applicant: ${applicant.fullName} <${applicant.email}>\nDiscipline: ${applicant.specialty}\nRecommendation: ${gemini.data.recommendation}\nTest Task:\n${gemini.data.suggestedTestTask}`,
    });

    return {
      status: 'awaiting_approval',
      inputSummary: `Candidate: ${applicant.fullName} (${applicant.specialty})`,
      outputSummary: sanitizeStr(
        `${gemini.data.summary} Score: ${cleanScore}/100 · Recommendation: ${gemini.data.recommendation}. Queued for CEO approval.`,
        2800
      ),
      structuredResult: {
        ...gemini.data,
        candidateScore: cleanScore,
        approvalIds: [approvalId],
      },
      createdApprovalIds: [approvalId],
      modelUsed: gemini.modelUsed,
      promptTokens: gemini.promptTokens,
      outputTokens: gemini.outputTokens,
      totalTokens: gemini.totalTokens,
      durationMs: gemini.durationMs,
      attempts: gemini.attempts,
    };
  },
};

export { createPendingApproval };
