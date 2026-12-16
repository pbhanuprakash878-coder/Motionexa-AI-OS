import { Type } from '@google/genai';
import {
  VALID_DOC_ID_REGEX,
  makeSafeDocId,
  sanitizeStr,
} from '../firestoreRest.ts';
import { runStructuredGemini } from '../geminiClient.ts';
import { checkFinalFileReleaseEligibility } from '../integrations.ts';
import { createPendingApproval, type AgentDefinition } from './definitions.ts';

// ============================================================================
// AGENT 4: AI PROJECT MANAGEMENT AGENT
// ============================================================================

export const projectManagementAgentDefinition: AgentDefinition = {
  slug: 'project_management',
  name: 'AI Project Management Agent',
  allowedRoles: ['ceo', 'operations'],
  defaultAction: 'recommend_assignment_and_plan',
  availableActions: [
    {
      id: 'recommend_assignment_and_plan',
      label: 'Recommend Editor & Production Plan',
      description:
        'Analyzes project requirements, real editor workload, and deadlines to recommend an editor assignment and production milestones.',
    },
    {
      id: 'check_release_readiness',
      label: 'Audit Final Delivery Release Gate',
      description:
        'Verifies whether a project satisfies verified payment (paid) and client preview approval before unwatermarked master delivery.',
    },
  ],
  systemInstruction: `You are the AI Project Management Agent for Motionexa Agency.
Rules:
1. Recommend editor assignments strictly from the real active editors provided in the prompt, balancing active workload and matching skills. If no editors exist in the roster, explicitly state that no editors are onboarded yet and recommend hiring/promoting an editor.
2. Never fabricate editor UIDs. Only output a recommendedEditorUid that appears verbatim in the supplied editor roster, or "unassigned".
3. Flag tight deadlines (<48 hours) or missing raw footage links as concrete operational risks.
4. Enforce that final unwatermarked files are NEVER released before verified payment (paymentStatus === "paid") and client approval.`,
  async execute(ctx) {
    const projectId = sanitizeStr(ctx.payload.projectId, 128);
    if (projectId && !VALID_DOC_ID_REGEX.test(projectId)) {
      throw new Error('Invalid projectId format. Document IDs must be alphanumeric, hyphen, or underscore.');
    }
    const projects = await ctx.listCollection<Record<string, unknown>>(
      'projects',
      100,
      ctx.workspaceContext?.projects || []
    );
    const targetProject = projectId
      ? projects.find((p) => p.id === projectId) || null
      : projects.find((p) => p.status !== 'COMPLETED' && p.status !== 'CANCELLED') || null;

    if (ctx.action === 'check_release_readiness') {
      if (!targetProject) {
        throw new Error('Select a project to audit final release readiness.');
      }
      const gate = checkFinalFileReleaseEligibility({
        paymentStatus: String(targetProject.paymentStatus || ''),
        status: String(targetProject.status || ''),
      });

      const gemini = await runStructuredGemini<{
        releaseApproved: boolean;
        summary: string;
        requiredStepsBeforeRelease: string[];
      }>({
        systemInstruction: this.systemInstruction,
        userPrompt: `Server-enforced payment & approval gate result: ${JSON.stringify(gate)}\nProject record: ${JSON.stringify({
          projectCode: targetProject.projectCode,
          title: targetProject.title,
          status: targetProject.status,
          paymentStatus: targetProject.paymentStatus,
          revisionsUsed: targetProject.revisionsUsed,
          revisionLimit: targetProject.revisionLimit,
        })}\nExplain the release status clearly and list any required steps before unwatermarked delivery.`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            releaseApproved: { type: Type.BOOLEAN },
            summary: { type: Type.STRING },
            requiredStepsBeforeRelease: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['releaseApproved', 'summary', 'requiredStepsBeforeRelease'],
        },
      });

      const approvalIds: string[] = [];
      if (gate.allowed) {
        const aprId = await createPendingApproval(ctx, {
          agentSlug: 'project_management',
          actionType: 'release_final_files',
          title: `Release Final Master Files: ${targetProject.projectCode}`,
          summary: `Payment verified as PAID and preview approved. Ready for CEO sign-off on unwatermarked release.`,
          targetCollection: 'projects',
          targetId: targetProject.id,
          payloadPreview: JSON.stringify(
            {
              projectCode: targetProject.projectCode,
              title: targetProject.title,
              paymentStatus: targetProject.paymentStatus,
              status: targetProject.status,
            },
            null,
            2
          ),
        });
        approvalIds.push(aprId);
      }

      return {
        status: gate.allowed ? 'awaiting_approval' : 'completed',
        inputSummary: `Release gate check on ${targetProject.projectCode} (${targetProject.title})`,
        outputSummary: sanitizeStr(`${gate.reason} ${gemini.data.summary}`, 2800),
        structuredResult: {
          projectId: targetProject.id,
          serverGateAllowed: gate.allowed,
          serverGateReason: gate.reason,
          ...gemini.data,
          releaseApproved: gate.allowed,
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
    }

    // Default: recommend_assignment_and_plan
    const workloadMap = new Map<string, { activeCount: number; completedCount: number }>();
    for (const p of projects) {
      const ed = String(p.editorUid || 'unassigned');
      if (ed === 'unassigned') continue;
      const cur = workloadMap.get(ed) || { activeCount: 0, completedCount: 0 };
      if (p.status === 'COMPLETED') cur.completedCount += 1;
      else if (p.status !== 'CANCELLED') cur.activeCount += 1;
      workloadMap.set(ed, cur);
    }

    let editorRoster: Array<{ uid: string; displayName: string; activeCount: number; completedCount: number }> = [];
    if (ctx.role === 'ceo') {
      const fallbackEditors = (ctx.workspaceContext?.editors || []).map((e) => ({
        id: e.uid,
        uid: e.uid,
        displayName: e.displayName,
        role: e.role || 'editor',
        status: e.status || 'active',
      }));
      const users = await ctx.listCollection<Record<string, unknown>>('users', 100, fallbackEditors);
      editorRoster = users
        .filter((u) => u.role === 'editor' && u.status === 'active')
        .map((u) => {
          const uid = String(u.uid || u.id);
          const load = workloadMap.get(uid) || { activeCount: 0, completedCount: 0 };
          return {
            uid,
            displayName: sanitizeStr(u.displayName, 120),
            activeCount: load.activeCount,
            completedCount: load.completedCount,
          };
        });
    } else {
      editorRoster = Array.from(workloadMap.entries()).map(([uid, load]) => ({
        uid,
        displayName: `Editor ${uid.slice(0, 8)}`,
        activeCount: load.activeCount,
        completedCount: load.completedCount,
      }));
    }

    const projectContext = targetProject
      ? {
          id: targetProject.id,
          projectCode: targetProject.projectCode,
          title: targetProject.title,
          serviceType: targetProject.serviceType,
          numberOfVideos: targetProject.numberOfVideos,
          videoDuration: targetProject.videoDuration,
          editingRequirements: targetProject.editingRequirements,
          rawFootageLinks: targetProject.rawFootageLinks,
          deadline: targetProject.deadline,
          status: targetProject.status,
          editorUid: targetProject.editorUid,
        }
      : {
          title: sanitizeStr(ctx.payload.title || 'New Production Brief', 160),
          serviceType: sanitizeStr(ctx.payload.serviceType || 'Short-Form Content', 80),
          numberOfVideos: Number(ctx.payload.numberOfVideos || 4),
          deadline: sanitizeStr(ctx.payload.deadline || '', 40),
          editingRequirements: sanitizeStr(ctx.payload.editingRequirements || '', 1500),
          status: 'NEW',
          editorUid: 'unassigned',
        };

    const todayIso = new Date().toISOString().slice(0, 10);
    const gemini = await runStructuredGemini<{
      recommendedEditorUid: string;
      recommendedEditorName: string;
      assignmentRationale: string;
      deadlineRisk: 'low' | 'medium' | 'high';
      productionMilestones: string[];
      missingInputs: string[];
      summary: string;
    }>({
      systemInstruction: this.systemInstruction,
      userPrompt: `Today is ${todayIso}.\nTarget project:\n${JSON.stringify(projectContext)}\n\nAvailable active editor roster (with current real workloads):\n${JSON.stringify(editorRoster)}\n\nRecommend the best editor assignment (must be an exact UID from the roster or "unassigned" if roster is empty), assess deadline risk, list missing inputs, and output concrete production milestones.`,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          recommendedEditorUid: { type: Type.STRING },
          recommendedEditorName: { type: Type.STRING },
          assignmentRationale: { type: Type.STRING },
          deadlineRisk: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
          productionMilestones: { type: Type.ARRAY, items: { type: Type.STRING } },
          missingInputs: { type: Type.ARRAY, items: { type: Type.STRING } },
          summary: { type: Type.STRING },
        },
        required: [
          'recommendedEditorUid',
          'recommendedEditorName',
          'assignmentRationale',
          'deadlineRisk',
          'productionMilestones',
          'missingInputs',
          'summary',
        ],
      },
    });

    const validEditorUids = new Set(editorRoster.map((e) => e.uid));
    const safeEditorUid = validEditorUids.has(gemini.data.recommendedEditorUid)
      ? gemini.data.recommendedEditorUid
      : 'unassigned';

    const approvalIds: string[] = [];
    if (targetProject && safeEditorUid !== 'unassigned' && safeEditorUid !== targetProject.editorUid) {
      const aprId = await createPendingApproval(ctx, {
        agentSlug: 'project_management',
        actionType: 'assign_editor',
        title: `Assign ${gemini.data.recommendedEditorName} to ${targetProject.projectCode}`,
        summary: gemini.data.assignmentRationale,
        targetCollection: 'projects',
        targetId: targetProject.id,
        payloadPreview: JSON.stringify(
          {
            projectId: targetProject.id,
            projectCode: targetProject.projectCode,
            recommendedEditorUid: safeEditorUid,
            recommendedEditorName: gemini.data.recommendedEditorName,
          },
          null,
          2
        ),
      });
      approvalIds.push(aprId);
    }

    return {
      status: approvalIds.length > 0 ? 'awaiting_approval' : 'completed',
      inputSummary: `Project plan for ${String(projectContext.title)} (${editorRoster.length} active editors checked)`,
      outputSummary: sanitizeStr(gemini.data.summary, 2800),
      structuredResult: {
        ...gemini.data,
        recommendedEditorUid: safeEditorUid,
        editorRosterCount: editorRoster.length,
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
// AGENT 5: AI NOTIFICATION AGENT
// ============================================================================

export const notificationAgentDefinition: AgentDefinition = {
  slug: 'notifications',
  name: 'AI Notification Agent',
  allowedRoles: ['ceo', 'operations'],
  defaultAction: 'scan_and_draft_alerts',
  availableActions: [
    {
      id: 'scan_and_draft_alerts',
      label: 'Scan Deadlines, Revisions & Payments',
      description:
        'Scans live Firestore projects, inquiries, and leads to generate prioritized in-app alerts for overdue deadlines, pending payments, and revisions.',
    },
  ],
  systemInstruction: `You are the AI Notification Agent for Motionexa Agency.
Rules:
1. Analyze ONLY the real records provided (projects, inquiries, leads). If there are zero issues or zero records, return an empty alerts array and clearly say no urgent operational alerts exist.
2. Prioritize alerts accurately:
   - "urgent": overdue project deadlines, unpaid projects ready for delivery, or revisions at limit.
   - "warning": deadlines within 48 hours, pending payments, or unreviewed editor applications/inquiries.
   - "info": routine status reminders or upcoming follow-ups.
3. Keep alert titles under 120 chars and messages concise and actionable. Never claim external emails or SMS were sent.`,
  async execute(ctx) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const projects = await ctx.listCollection<Record<string, unknown>>(
      'projects',
      100,
      ctx.workspaceContext?.projects || []
    );
    const inquiries =
      ctx.role === 'ceo'
        ? await ctx.listCollection<Record<string, unknown>>(
            'inquiries',
            50,
            ctx.workspaceContext?.inquiries || []
          )
        : [];
    const leads =
      ctx.role === 'ceo'
        ? await ctx.listCollection<Record<string, unknown>>(
            'leads',
            50,
            ctx.workspaceContext?.leads || []
          )
        : [];

    const snapshot = {
      today: todayIso,
      projects: projects
        .filter((p) => p.status !== 'COMPLETED' && p.status !== 'CANCELLED')
        .map((p) => ({
          id: p.id,
          projectCode: p.projectCode,
          title: p.title,
          status: p.status,
          paymentStatus: p.paymentStatus,
          deadline: p.deadline,
          revisionsUsed: p.revisionsUsed,
          revisionLimit: p.revisionLimit,
          editorUid: p.editorUid,
        })),
      newInquiries: inquiries
        .filter((i) => i.status === 'new')
        .map((i) => ({
          id: i.id,
          type: i.inquiryType,
          fullName: i.fullName,
          serviceOrRole: i.serviceOrRole,
        })),
      dueFollowUpLeads: leads
        .filter((l) => !l.unsubscribed && l.nextFollowUpDate && String(l.nextFollowUpDate) <= todayIso)
        .map((l) => ({
          id: l.id,
          brandName: l.brandName,
          outreachStatus: l.outreachStatus,
          nextFollowUpDate: l.nextFollowUpDate,
        })),
    };

    const gemini = await runStructuredGemini<{
      summary: string;
      alerts: Array<{
        title: string;
        message: string;
        severity: 'info' | 'warning' | 'urgent';
      }>;
    }>({
      systemInstruction: this.systemInstruction,
      userPrompt: `Inspect this real-time Motionexa OS operational snapshot and produce up to 5 actionable in-app notifications (or 0 if everything is clear):\n${JSON.stringify(snapshot)}`,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          alerts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                message: { type: Type.STRING },
                severity: { type: Type.STRING, enum: ['info', 'warning', 'urgent'] },
              },
              required: ['title', 'message', 'severity'],
            },
          },
        },
        required: ['summary', 'alerts'],
      },
    });

    const createNotifications = ctx.payload.publishInApp !== false;
    const createdNotificationIds: string[] = [];
    if (createNotifications) {
      for (const alert of (gemini.data.alerts || []).slice(0, 5)) {
        const ntfId = makeSafeDocId('ntf');
        const severity = ['info', 'warning', 'urgent'].includes(alert.severity)
          ? alert.severity
          : 'info';
        await ctx.createDoc(
          'notifications',
          ntfId,
          {
            recipientUid: ctx.uid,
            title: sanitizeStr(alert.title, 140) || 'Motionexa Alert',
            message: sanitizeStr(alert.message, 500) || 'Review operational update.',
            severity,
            read: false,
            createdBy: ctx.uid,
          },
          ['createdAt', 'updatedAt']
        );
        createdNotificationIds.push(ntfId);
      }
    }

    return {
      status: 'completed',
      inputSummary: `Scanned ${snapshot.projects.length} open projects, ${snapshot.newInquiries.length} new inquiries, ${snapshot.dueFollowUpLeads.length} due follow-ups`,
      outputSummary: sanitizeStr(
        `${gemini.data.summary} (${createdNotificationIds.length} in-app alerts published)`,
        2800
      ),
      structuredResult: {
        ...gemini.data,
        createdNotificationIds,
      },
      createdApprovalIds: [],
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
// AGENT 6: CEO AI ASSISTANT
// ============================================================================

export const ceoAssistantAgentDefinition: AgentDefinition = {
  slug: 'ceo_assistant',
  name: 'CEO AI Assistant',
  allowedRoles: ['ceo'],
  defaultAction: 'executive_briefing',
  availableActions: [
    {
      id: 'executive_briefing',
      label: 'Run Executive KPI & Strategy Briefing',
      description:
        'Analyzes actual Firestore revenue, pipeline, clients, projects, inquiries, and pending approvals to answer founder questions with zero invented numbers.',
    },
  ],
  systemInstruction: `You are the private CEO AI Assistant for the founder of Motionexa Agency.
Rules:
1. Ground EVERY metric, count, and dollar/rupee figure strictly in the live Firestore snapshot supplied in the prompt.
2. NEVER invent sample revenue, fake clients, or placeholder growth percentages. If a figure is 0, report 0 honestly and suggest the highest-leverage next step.
3. Explain recommendations in clear, practical business English suitable for a non-technical agency founder.
4. Highlight pending CEO approvals, cashflow bottlenecks (unpaid projects), and operational risks first.`,
  async execute(ctx) {
    const question =
      sanitizeStr(ctx.payload.question, 1000) ||
      'Give me an executive summary of Motionexa Agency right now: revenue, active projects, leads pipeline, pending approvals, and top 3 priorities.';

    const fallbackSettings = ctx.workspaceContext?.settings
      ? ({ id: 'general', ...ctx.workspaceContext.settings } as Record<string, unknown> & { id: string })
      : null;

    const [leads, clients, projects, inquiries, approvals, settingsDoc] = await Promise.all([
      ctx.listCollection<Record<string, unknown>>('leads', 100, ctx.workspaceContext?.leads || []),
      ctx.listCollection<Record<string, unknown>>('clients', 100, ctx.workspaceContext?.clients || []),
      ctx.listCollection<Record<string, unknown>>('projects', 100, ctx.workspaceContext?.projects || []),
      ctx.listCollection<Record<string, unknown>>('inquiries', 100, ctx.workspaceContext?.inquiries || []),
      ctx.listCollection<Record<string, unknown>>('agentApprovals', 50, ctx.workspaceContext?.approvals || []),
      ctx.getDoc<Record<string, unknown>>('companySettings', 'general', fallbackSettings),
    ]);

    const todayIso = new Date().toISOString().slice(0, 10);
    const paidRevenue = projects
      .filter((p) => p.paymentStatus === 'paid')
      .reduce((sum, p) => sum + Number(p.agreedPrice || 0), 0);
    const pendingPayments = projects
      .filter((p) => p.paymentStatus !== 'paid' && p.status !== 'CANCELLED')
      .reduce((sum, p) => sum + Number(p.agreedPrice || 0), 0);
    const editorPayouts = projects
      .filter((p) => p.status !== 'CANCELLED')
      .reduce((sum, p) => sum + Number(p.editorPayout || 0), 0);
    const monthlyExpenses = Number(settingsDoc?.monthlyOperatingExpenses || 0);
    const delayedProjects = projects.filter(
      (p) =>
        p.status !== 'COMPLETED' &&
        p.status !== 'CANCELLED' &&
        Boolean(p.deadline) &&
        String(p.deadline) < todayIso
    );

    const kpiSnapshot = {
      asOfDate: todayIso,
      currency: String(settingsDoc?.currency || 'USD'),
      financials: {
        paidRevenue,
        pendingClientPayments: pendingPayments,
        editorPayouts,
        monthlyOperatingExpenses: monthlyExpenses,
        netProfit: paidRevenue - editorPayouts - monthlyExpenses,
      },
      leads: {
        total: leads.length,
        qualifiedOrFurther: leads.filter((l) =>
          ['QUALIFIED', 'MESSAGE READY', 'APPROVED', 'CONTACTED', 'REPLIED', 'INTERESTED', 'CONVERTED'].includes(
            String(l.outreachStatus)
          )
        ).length,
        converted: leads.filter((l) => l.outreachStatus === 'CONVERTED').length,
        unsubscribed: leads.filter((l) => l.unsubscribed === true).length,
      },
      clients: {
        total: clients.length,
        activeOrOnboarding: clients.filter((c) => c.status === 'active' || c.status === 'onboarding').length,
      },
      projects: {
        total: projects.length,
        active: projects.filter(
          (p) =>
            !['NEW', 'PAYMENT PENDING', 'READY FOR ASSIGNMENT', 'COMPLETED', 'CANCELLED'].includes(
              String(p.status)
            )
        ).length,
        completed: projects.filter((p) => p.status === 'COMPLETED').length,
        delayed: delayedProjects.length,
      },
      inquiries: {
        newProjectQuotes: inquiries.filter((i) => i.status === 'new' && i.inquiryType !== 'career_application').length,
        newEditorApplications: inquiries.filter((i) => i.status === 'new' && i.inquiryType === 'career_application')
          .length,
      },
      pendingCeoApprovals: approvals.filter((a) => a.status === 'pending').length,
    };

    const gemini = await runStructuredGemini<{
      executiveAnswer: string;
      keyMetricsHighlights: string[];
      risksAndBottlenecks: string[];
      recommendedNextActions: string[];
    }>({
      systemInstruction: this.systemInstruction,
      userPrompt: `CEO Question: ${question}\n\nVerified Real-Time Firestore Business Snapshot:\n${JSON.stringify(kpiSnapshot)}`,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveAnswer: { type: Type.STRING },
          keyMetricsHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
          risksAndBottlenecks: { type: Type.ARRAY, items: { type: Type.STRING } },
          recommendedNextActions: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'executiveAnswer',
          'keyMetricsHighlights',
          'risksAndBottlenecks',
          'recommendedNextActions',
        ],
      },
    });

    return {
      status: 'completed',
      inputSummary: `CEO query: ${question.slice(0, 140)}`,
      outputSummary: sanitizeStr(gemini.data.executiveAnswer, 2800),
      structuredResult: {
        ...gemini.data,
        verifiedKpiSnapshot: kpiSnapshot,
      },
      createdApprovalIds: [],
      modelUsed: gemini.modelUsed,
      promptTokens: gemini.promptTokens,
      outputTokens: gemini.outputTokens,
      totalTokens: gemini.totalTokens,
      durationMs: gemini.durationMs,
      attempts: gemini.attempts,
    };
  },
};
