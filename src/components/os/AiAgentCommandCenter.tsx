import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import {
  AgentApiError,
  decideAgentApprovalApi,
  runAiAgent,
  syncAgentControlStatesApi,
  type AgentErrorDiagnostic,
  type RunAgentResponse,
  type WorkspaceContextInput,
} from '../../lib/agentApi';
import { fetchAllUsers, toggleAiAgentStatus } from '../../lib/firestoreService';
import type {
  AgentApprovalRecord,
  AgentTaskRecord,
  AiAgentRecord,
  AiAgentSlug,
  ClientRecord,
  CompanySettingsRecord,
  InquiryRecord,
  LeadRecord,
  ProjectRecord,
  UserProfile,
} from '../../types/os';

interface AiAgentCommandCenterProps {
  profile: UserProfile;
  agents: AiAgentRecord[];
  leads: LeadRecord[];
  clients?: ClientRecord[];
  projects: ProjectRecord[];
  inquiries: InquiryRecord[];
  settings?: CompanySettingsRecord | null;
  tasks: AgentTaskRecord[];
  approvals: AgentApprovalRecord[];
}

const AGENT_META: Array<{
  slug: AiAgentSlug;
  name: string;
  roles: Array<UserProfile['role']>;
  shortSummary: string;
}> = [
  {
    slug: 'sales',
    name: 'AI Sales Agent',
    roles: ['ceo'],
    shortSummary: 'Lead evaluation, compliant Email & IG DM drafts, follow-up audit.',
  },
  {
    slug: 'client_management',
    name: 'AI Client Management Agent',
    roles: ['ceo', 'client'],
    shortSummary: 'Enquiry triage, quotations, missing-brief checks & onboarding plans.',
  },
  {
    slug: 'editor_hiring',
    name: 'AI Editor Hiring Agent',
    roles: ['ceo'],
    shortSummary: 'Portfolio & skill evaluation, test-edit briefs, CEO hiring queue.',
  },
  {
    slug: 'project_management',
    name: 'AI Project Management Agent',
    roles: ['ceo', 'operations'],
    shortSummary: 'Workload-based editor matching, milestones & payment release gate.',
  },
  {
    slug: 'notifications',
    name: 'AI Notification Agent',
    roles: ['ceo', 'operations'],
    shortSummary: 'Deadline, revision, payment & application monitoring alerts.',
  },
  {
    slug: 'ceo_assistant',
    name: 'CEO AI Assistant',
    roles: ['ceo'],
    shortSummary: 'Executive KPI briefings & strategy strictly from live Firestore data.',
  },
];

function formatTs(ts?: { toDate?: () => Date } | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  return ts.toDate().toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AiAgentCommandCenter({
  profile,
  agents,
  leads,
  clients = [],
  projects,
  inquiries,
  settings = null,
  tasks,
  approvals,
}: AiAgentCommandCenterProps) {
  const permittedMeta = useMemo(
    () => AGENT_META.filter((m) => m.roles.includes(profile.role)),
    [profile.role]
  );

  const [section, setSection] = useState<'workbench' | 'approvals' | 'history'>('workbench');
  const [selectedSlug, setSelectedSlug] = useState<AiAgentSlug>(permittedMeta[0]?.slug || 'sales');
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runErrorDiagnostic, setRunErrorDiagnostic] = useState<AgentErrorDiagnostic | null>(null);
  const [lastResult, setLastResult] = useState<RunAgentResponse | null>(null);
  const [editorRoster, setEditorRoster] = useState<
    Array<{ uid: string; displayName: string; role: string; status: string }>
  >([]);

  useEffect(() => {
    if (profile.role !== 'ceo' || agents.length === 0) return;
    const states: Record<string, string> = {};
    agents.forEach((a) => {
      states[a.slug] = a.status;
    });
    syncAgentControlStatesApi(states);
  }, [profile.role, agents]);

  useEffect(() => {
    if (profile.role !== 'ceo') return;
    let active = true;
    fetchAllUsers()
      .then((users) => {
        if (!active) return;
        setEditorRoster(
          users
            .filter((u) => u.role === 'editor' && u.status === 'active')
            .map((u) => ({
              uid: u.uid,
              displayName: u.displayName,
              role: u.role,
              status: u.status,
            }))
        );
      })
      .catch(() => {
        // Non-blocking: editor roster will simply be empty until editors are onboarded
      });
    return () => {
      active = false;
    };
  }, [profile.role]);

  // Per-agent inputs
  const [salesMode, setSalesMode] = useState<'research_and_draft_lead' | 'audit_followups'>(
    'research_and_draft_lead'
  );
  const [salesLeadId, setSalesLeadId] = useState('');
  const [salesBrandName, setSalesBrandName] = useState('');
  const [salesWebsite, setSalesWebsite] = useState('');
  const [salesInstagram, setSalesInstagram] = useState('');
  const [salesEmail, setSalesEmail] = useState('');
  const [salesIndustry, setSalesIndustry] = useState('');
  const [salesNotes, setSalesNotes] = useState('');

  const [clientInquiryId, setClientInquiryId] = useState('');
  const [clientCompany, setClientCompany] = useState(profile.companyName || '');
  const [clientService, setClientService] = useState('Short-Form Content');
  const [clientVideos, setClientVideos] = useState(8);
  const [clientDuration, setClientDuration] = useState('30-60s');
  const [clientDeadline, setClientDeadline] = useState('');
  const [clientBrief, setClientBrief] = useState('');

  const [hiringInquiryId, setHiringInquiryId] = useState('');
  const [hiringName, setHiringName] = useState('');
  const [hiringEmail, setHiringEmail] = useState('');
  const [hiringPortfolio, setHiringPortfolio] = useState('');
  const [hiringSpecialty, setHiringSpecialty] = useState('Short-Form Video Editor');
  const [hiringExperience, setHiringExperience] = useState('');

  const [pmMode, setPmMode] = useState<'recommend_assignment_and_plan' | 'check_release_readiness'>(
    'recommend_assignment_and_plan'
  );
  const [pmProjectId, setPmProjectId] = useState('');
  const [pmManualBrief, setPmManualBrief] = useState('');

  const [notifPublish, setNotifPublish] = useState(true);
  const [ceoQuestion, setCeoQuestion] = useState('');

  // Approval decisions
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [decisionNotice, setDecisionNotice] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionDiagnostic, setDecisionDiagnostic] = useState<AgentErrorDiagnostic | null>(null);

  const agentRecordBySlug = useMemo(() => {
    const map = new Map<AiAgentSlug, AiAgentRecord>();
    agents.forEach((a) => map.set(a.slug, a));
    return map;
  }, [agents]);

  const selectedAgentRecord = agentRecordBySlug.get(selectedSlug);
  const pendingApprovalsCount = approvals.filter((a) => a.status === 'pending').length;
  const quoteInquiries = useMemo(
    () => inquiries.filter((i) => i.inquiryType !== 'career_application'),
    [inquiries]
  );
  const careerApplications = useMemo(
    () => inquiries.filter((i) => i.inquiryType === 'career_application'),
    [inquiries]
  );

  const buildWorkspaceContext = (targetSlug?: AiAgentSlug): WorkspaceContextInput => {
    const controlRecord = targetSlug ? agentRecordBySlug.get(targetSlug) : undefined;
    return {
      agentControl: controlRecord
        ? {
            status: controlRecord.status,
            tasksCompleted: Number(controlRecord.tasksCompleted || 0),
          }
        : undefined,
      leads: leads.map((l) => ({
        id: l.id,
        brandName: l.brandName,
        website: l.website,
        instagramUrl: l.instagramUrl,
        businessEmail: l.businessEmail,
        industry: l.industry,
        contactName: l.contactName,
        leadScore: l.leadScore,
        researchNotes: l.researchNotes,
        outreachStatus: l.outreachStatus,
        outreachChannel: l.outreachChannel,
        draftEmailSubject: l.draftEmailSubject,
        draftEmailBody: l.draftEmailBody,
        draftInstagramDm: l.draftInstagramDm,
        unsubscribed: l.unsubscribed,
        lastContactDate: l.lastContactDate,
        nextFollowUpDate: l.nextFollowUpDate,
      })),
      clients: clients.map((c) => ({
        id: c.id,
        clientName: c.clientName,
        company: c.company,
        email: c.email,
        serviceRequested: c.serviceRequested,
        agreedPrice: c.agreedPrice,
        status: c.status,
      })),
      projects: projects.map((p) => ({
        id: p.id,
        projectCode: p.projectCode,
        title: p.title,
        serviceType: p.serviceType,
        numberOfVideos: p.numberOfVideos,
        videoDuration: p.videoDuration,
        editingRequirements: p.editingRequirements,
        rawFootageLinks: p.rawFootageLinks,
        deadline: p.deadline,
        agreedPrice: p.agreedPrice,
        editorPayout: p.editorPayout,
        revisionLimit: p.revisionLimit,
        revisionsUsed: p.revisionsUsed,
        status: p.status,
        paymentStatus: p.paymentStatus,
        editorUid: p.editorUid,
      })),
      inquiries: inquiries.map((i) => ({
        id: i.id,
        inquiryType: i.inquiryType,
        fullName: i.fullName,
        email: i.email,
        companyOrPortfolio: i.companyOrPortfolio,
        serviceOrRole: i.serviceOrRole,
        message: i.message,
        status: i.status,
      })),
      approvals: approvals.map((a) => ({
        id: a.id,
        agentSlug: a.agentSlug,
        actionType: a.actionType,
        title: a.title,
        summary: a.summary,
        targetCollection: a.targetCollection,
        targetId: a.targetId,
        payloadPreview: a.payloadPreview,
        status: a.status,
      })),
      settings: settings
        ? {
            currency: settings.currency,
            defaultRevisionLimit: settings.defaultRevisionLimit,
            defaultTurnaroundDays: settings.defaultTurnaroundDays,
            monthlyOperatingExpenses: settings.monthlyOperatingExpenses,
          }
        : null,
      editors: editorRoster,
    };
  };

  const handleToggle = async (agent: AiAgentRecord) => {
    setRunError(null);
    setRunErrorDiagnostic(null);
    setBusyToggleId(agent.id);
    try {
      await toggleAiAgentStatus(agent, profile);
      const nextStatus = agent.status === 'active' ? 'paused' : 'active';
      await syncAgentControlStatesApi({ [agent.slug]: nextStatus });
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Unable to update agent state.');
    } finally {
      setBusyToggleId(null);
    }
  };

  const handleRunAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunError(null);
    setRunErrorDiagnostic(null);
    setLastResult(null);
    setRunning(true);

    try {
      let action: string | undefined;
      let payload: Record<string, unknown> = {};

      if (selectedSlug === 'sales') {
        action = salesMode;
        if (salesMode === 'research_and_draft_lead') {
          payload = salesLeadId
            ? { leadId: salesLeadId }
            : {
                brandName: salesBrandName,
                website: salesWebsite,
                instagramUrl: salesInstagram,
                businessEmail: salesEmail,
                industry: salesIndustry,
                notes: salesNotes,
              };
        }
      } else if (selectedSlug === 'client_management') {
        action = 'triage_inquiry_and_quote';
        payload = clientInquiryId
          ? { inquiryId: clientInquiryId }
          : {
              company: clientCompany,
              serviceRequested: clientService,
              numberOfVideos: clientVideos,
              videoDuration: clientDuration,
              deadline: clientDeadline,
              editingRequirements: clientBrief,
            };
      } else if (selectedSlug === 'editor_hiring') {
        action = 'evaluate_applicant';
        payload = hiringInquiryId
          ? { inquiryId: hiringInquiryId }
          : {
              fullName: hiringName,
              email: hiringEmail,
              portfolioUrl: hiringPortfolio,
              specialty: hiringSpecialty,
              experience: hiringExperience,
            };
      } else if (selectedSlug === 'project_management') {
        action = pmMode;
        payload = pmProjectId
          ? { projectId: pmProjectId }
          : { title: 'Production Brief', editingRequirements: pmManualBrief };
      } else if (selectedSlug === 'notifications') {
        action = 'scan_and_draft_alerts';
        payload = { publishInApp: notifPublish };
      } else if (selectedSlug === 'ceo_assistant') {
        action = 'executive_briefing';
        payload = { question: ceoQuestion };
      }

      const result = await runAiAgent(
        selectedSlug,
        action,
        payload,
        buildWorkspaceContext(selectedSlug)
      );
      setLastResult(result);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Agent execution failed.');
      if (err instanceof AgentApiError && err.diagnostic) {
        setRunErrorDiagnostic(err.diagnostic);
      }
    } finally {
      setRunning(false);
    }
  };

  const handleDecision = async (approval: AgentApprovalRecord, decision: 'approve' | 'reject') => {
    setDecisionError(null);
    setDecisionDiagnostic(null);
    setDecisionNotice(null);
    setDecidingId(approval.id);
    try {
      const res = await decideAgentApprovalApi({
        approvalId: approval.id,
        decision,
        decisionNote: decisionNotes[approval.id] || '',
        workspaceContext: buildWorkspaceContext(approval.agentSlug),
      });
      setDecisionNotice(`${res.status.toUpperCase()}: ${res.executionMessage}`);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Unable to process decision.');
      if (err instanceof AgentApiError && err.diagnostic) {
        setDecisionDiagnostic(err.diagnostic);
      }
    } finally {
      setDecidingId(null);
    }
  };

  const totalTokensUsed = useMemo(
    () => tasks.reduce((sum, t) => sum + Number(t.totalTokens || 0), 0),
    [tasks]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
            {profile.role === 'ceo' ? 'AI Agent Command Center' : 'Motionexa AI Assistants'}
          </h1>
          <p className="mt-1 text-sm text-[#A1A8B6]">
            Connected to the server-side Gemini AI backend with role-based permissions, Firestore audit logs, and CEO approval gates.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#13161B] border border-white/[0.10] rounded-lg self-start">
          {(
            [
              { id: 'workbench', label: 'Agent Runner' },
              {
                id: 'approvals',
                label: `Approvals (${pendingApprovalsCount})`,
              },
              { id: 'history', label: `Task Logs (${tasks.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                section === tab.id
                  ? 'bg-[#F4F5F7] text-[#090A0C] font-semibold'
                  : 'text-[#A1A8B6] hover:text-[#F4F5F7]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* WORKBENCH VIEW */}
      {section === 'workbench' && (
        <div className="space-y-6">
          {/* Agent Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {permittedMeta.map((meta) => {
              const record = agentRecordBySlug.get(meta.slug);
              const isSelected = selectedSlug === meta.slug;
              const isActive = record?.status === 'active';
              return (
                <div
                  key={meta.slug}
                  className={`rounded-xl p-5 border transition-colors flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'bg-[#1B1F27] border-[#F4F5F7]'
                      : 'bg-[#13161B] border-white/[0.08] hover:border-white/[0.20]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSlug(meta.slug);
                          setRunError(null);
                          setLastResult(null);
                        }}
                        className="font-display text-sm font-semibold text-[#F4F5F7] text-left hover:text-[#E5E8EE] cursor-pointer"
                      >
                        {meta.name}
                      </button>
                      {profile.role === 'ceo' && (
                        <span
                          className={`text-[11px] font-mono font-medium ${
                            isActive ? 'text-emerald-400' : 'text-[#7B8494]'
                          }`}
                        >
                          {isActive ? 'ACTIVE' : 'PAUSED'}
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-[#A1A8B6] leading-relaxed">
                      {meta.shortSummary}
                    </p>
                    {record && (() => {
                      const verifiedTaskCount = tasks.filter(
                        (t) =>
                          t.agentSlug === meta.slug &&
                          (t.status === 'completed' || t.status === 'awaiting_approval')
                      ).length;
                      const verifiedTotal = Math.max(Number(record.tasksCompleted || 0), verifiedTaskCount);
                      return (
                        <p
                          className={`mt-2.5 text-[11px] font-mono tabular-nums ${
                            verifiedTotal > 0 ? 'text-emerald-400' : 'text-[#7B8494]'
                          }`}
                        >
                          {verifiedTotal > 0
                            ? `Verified Execution · ${verifiedTotal} completed`
                            : 'Configured · 0 verified runs'}
                        </p>
                      );
                    })()}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-white/[0.07]">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSlug(meta.slug);
                        setRunError(null);
                        setLastResult(null);
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#F4F5F7] text-[#090A0C]'
                          : 'bg-[#090A0C] text-[#F4F5F7] border border-white/[0.10] hover:bg-[#1B1F27]'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {isSelected ? 'Selected' : 'Open Runner'}
                    </button>

                    {profile.role === 'ceo' && record && (
                      <button
                        type="button"
                        disabled={busyToggleId === record.id}
                        onClick={() => handleToggle(record)}
                        title={isActive ? 'Pause Agent' : 'Activate Agent'}
                        className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-white/[0.10] bg-[#090A0C] text-[#F4F5F7] hover:bg-[#1B1F27] cursor-pointer"
                      >
                        {isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 text-[#E5E8EE]" />}
                        {isActive ? 'Pause' : 'Activate'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Agent Runner Form */}
          <div className="bg-[#13161B] border border-white/[0.10] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
                  {AGENT_META.find((m) => m.slug === selectedSlug)?.name}
                </h2>
                <p className="text-xs text-[#A1A8B6] mt-0.5">
                  Server-enforced Gemini execution · Sensitive actions queue for CEO approval automatically.
                </p>
              </div>
              {profile.role === 'ceo' && selectedAgentRecord && selectedAgentRecord.status !== 'active' && (
                <button
                  type="button"
                  onClick={() => handleToggle(selectedAgentRecord)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Activate Agent to Run
                </button>
              )}
            </div>

            {runError && (
              <div className="p-4 bg-[#1B1F27] border border-white/[0.20] rounded-lg text-sm text-[#F4F5F7] space-y-2">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-[#E5E8EE] shrink-0 mt-0.5" />
                  <span>{runError}</span>
                </div>
                {runErrorDiagnostic && (
                  <div className="pl-6 pt-2 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono text-[#A1A8B6]">
                    {runErrorDiagnostic.requestId && (
                      <span>Request ID: {runErrorDiagnostic.requestId}</span>
                    )}
                    {runErrorDiagnostic.taskId && <span>Task ID: {runErrorDiagnostic.taskId}</span>}
                    {runErrorDiagnostic.uid && <span>UID: {runErrorDiagnostic.uid}</span>}
                    {runErrorDiagnostic.detectedRole && (
                      <span>Detected Role: {runErrorDiagnostic.detectedRole}</span>
                    )}
                    {runErrorDiagnostic.agentSlug && (
                      <span>Agent: {runErrorDiagnostic.agentSlug}</span>
                    )}
                    {runErrorDiagnostic.operation && (
                      <span>Operation: {runErrorDiagnostic.operation}</span>
                    )}
                    {runErrorDiagnostic.collection && (
                      <span>
                        Collection: {runErrorDiagnostic.collection}
                        {runErrorDiagnostic.docId ? `/${runErrorDiagnostic.docId}` : ''}
                      </span>
                    )}
                    {runErrorDiagnostic.errorCode && (
                      <span>Error Code: {runErrorDiagnostic.errorCode}</span>
                    )}
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleRunAgent} className="space-y-4">
              {/* SALES AGENT INPUTS */}
              {selectedSlug === 'sales' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'research_and_draft_lead', label: 'Evaluate Prospect & Draft Outreach' },
                        { id: 'audit_followups', label: 'Audit All CRM Follow-Ups' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSalesMode(m.id)}
                        className={`px-3 py-1.5 text-xs rounded-md border cursor-pointer ${
                          salesMode === m.id
                            ? 'bg-[#F4F5F7] text-[#090A0C] border-[#F4F5F7] font-semibold'
                            : 'bg-[#090A0C] text-[#A1A8B6] border-white/[0.10]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {salesMode === 'research_and_draft_lead' ? (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs text-[#A1A8B6] mb-1.5">
                          Select Existing CRM Lead (or leave blank to evaluate a new approved prospect)
                        </label>
                        <select
                          value={salesLeadId}
                          onChange={(e) => setSalesLeadId(e.target.value)}
                          className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
                        >
                          <option value="">New Prospect Input Below</option>
                          {leads.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.brandName} ({l.outreachStatus} · Score {l.leadScore})
                            </option>
                          ))}
                        </select>
                      </div>

                      {!salesLeadId && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <input
                            type="text"
                            placeholder="Brand Name *"
                            value={salesBrandName}
                            onChange={(e) => setSalesBrandName(e.target.value)}
                            className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                          />
                          <input
                            type="text"
                            placeholder="Industry (e.g., DTC Skincare, SaaS)"
                            value={salesIndustry}
                            onChange={(e) => setSalesIndustry(e.target.value)}
                            className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                          />
                          <input
                            type="email"
                            placeholder="Business Email (optional)"
                            value={salesEmail}
                            onChange={(e) => setSalesEmail(e.target.value)}
                            className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                          />
                          <input
                            type="text"
                            placeholder="Website URL"
                            value={salesWebsite}
                            onChange={(e) => setSalesWebsite(e.target.value)}
                            className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                          />
                          <input
                            type="text"
                            placeholder="Instagram URL"
                            value={salesInstagram}
                            onChange={(e) => setSalesInstagram(e.target.value)}
                            className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none sm:col-span-2"
                          />
                          <textarea
                            rows={2}
                            placeholder="Public observations about their videos, Reels, or content gaps..."
                            value={salesNotes}
                            onChange={(e) => setSalesNotes(e.target.value)}
                            className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none sm:col-span-2"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-[#A1A8B6]">
                      Will inspect all {leads.length} real CRM leads, skip unsubscribed contacts, and prioritize follow-up dates.
                    </p>
                  )}
                </div>
              )}

              {/* CLIENT MANAGEMENT AGENT INPUTS */}
              {selectedSlug === 'client_management' && (
                <div className="space-y-4">
                  {profile.role === 'ceo' && (
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">
                        Select Website Project Inquiry (or enter brief manually)
                      </label>
                      <select
                        value={clientInquiryId}
                        onChange={(e) => setClientInquiryId(e.target.value)}
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
                      >
                        <option value="">Manual Client Brief Below</option>
                        {quoteInquiries.map((inq) => (
                          <option key={inq.id} value={inq.id}>
                            {inq.fullName} — {inq.companyOrPortfolio || inq.serviceOrRole} ({inq.status})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {!clientInquiryId && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <input
                        type="text"
                        placeholder="Brand / Company Name"
                        value={clientCompany}
                        onChange={(e) => setClientCompany(e.target.value)}
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                      />
                      <select
                        value={clientService}
                        onChange={(e) => setClientService(e.target.value)}
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
                      >
                        <option>Short-Form Content</option>
                        <option>Long-Form Video</option>
                        <option>Video Editing</option>
                        <option>Graphic Design</option>
                        <option>Content Repurposing</option>
                        <option>Full Retainer</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={clientVideos}
                        onChange={(e) => setClientVideos(Number(e.target.value))}
                        placeholder="Number of videos"
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm font-mono text-[#F4F5F7] outline-none"
                      />
                      <input
                        type="text"
                        value={clientDuration}
                        onChange={(e) => setClientDuration(e.target.value)}
                        placeholder="Duration (e.g., 45s / 15 min)"
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                      />
                      <input
                        type="date"
                        value={clientDeadline}
                        onChange={(e) => setClientDeadline(e.target.value)}
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none sm:col-span-2"
                      />
                      <textarea
                        rows={3}
                        placeholder="Describe editing style, reference videos, raw footage availability, or ask service/pricing questions..."
                        value={clientBrief}
                        onChange={(e) => setClientBrief(e.target.value)}
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none sm:col-span-2"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* EDITOR HIRING AGENT INPUTS */}
              {selectedSlug === 'editor_hiring' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">
                      Select Careers Application (or paste candidate details below)
                    </label>
                    <select
                      value={hiringInquiryId}
                      onChange={(e) => setHiringInquiryId(e.target.value)}
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
                    >
                      <option value="">Manual Candidate Evaluation Below</option>
                      {careerApplications.map((app) => (
                        <option key={app.id} value={app.id}>
                          {app.fullName} — {app.serviceOrRole} ({app.status})
                        </option>
                      ))}
                    </select>
                  </div>

                  {!hiringInquiryId && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <input
                        type="text"
                        placeholder="Applicant Full Name *"
                        value={hiringName}
                        onChange={(e) => setHiringName(e.target.value)}
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                      />
                      <input
                        type="email"
                        placeholder="Applicant Email"
                        value={hiringEmail}
                        onChange={(e) => setHiringEmail(e.target.value)}
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                      />
                      <input
                        type="text"
                        placeholder="Portfolio / Showreel URL"
                        value={hiringPortfolio}
                        onChange={(e) => setHiringPortfolio(e.target.value)}
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                      />
                      <input
                        type="text"
                        placeholder="Specialty"
                        value={hiringSpecialty}
                        onChange={(e) => setHiringSpecialty(e.target.value)}
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                      />
                      <textarea
                        rows={3}
                        placeholder="Software stack (Premiere, AE, Resolve), years of experience, weekly capacity, expected rate *"
                        value={hiringExperience}
                        onChange={(e) => setHiringExperience(e.target.value)}
                        className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none sm:col-span-2"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* PROJECT MANAGEMENT AGENT INPUTS */}
              {selectedSlug === 'project_management' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'recommend_assignment_and_plan', label: 'Recommend Editor & Milestones' },
                        { id: 'check_release_readiness', label: 'Audit Payment & Final Release Gate' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPmMode(m.id)}
                        className={`px-3 py-1.5 text-xs rounded-md border cursor-pointer ${
                          pmMode === m.id
                            ? 'bg-[#F4F5F7] text-[#090A0C] border-[#F4F5F7] font-semibold'
                            : 'bg-[#090A0C] text-[#A1A8B6] border-white/[0.10]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">Select Project</label>
                    <select
                      value={pmProjectId}
                      onChange={(e) => setPmProjectId(e.target.value)}
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
                    >
                      <option value="">
                        {projects.length > 0 ? 'Auto-pick next active project (or enter brief)' : 'No projects yet — enter brief below'}
                      </option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.projectCode} — {p.title} ({p.status} · {p.paymentStatus})
                        </option>
                      ))}
                    </select>
                  </div>

                  {!pmProjectId && pmMode === 'recommend_assignment_and_plan' && (
                    <textarea
                      rows={2}
                      placeholder="Optional production scope to plan milestones..."
                      value={pmManualBrief}
                      onChange={(e) => setPmManualBrief(e.target.value)}
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                    />
                  )}
                </div>
              )}

              {/* NOTIFICATION AGENT INPUTS */}
              {selectedSlug === 'notifications' && (
                <div className="space-y-3">
                  <p className="text-xs text-[#A1A8B6]">
                    Scans live open projects ({projects.length}), inquiries ({inquiries.length}), and leads ({leads.length}) for overdue deadlines, revision limits, pending payments, and due follow-ups.
                  </p>
                  <label className="inline-flex items-center gap-2 text-xs text-[#F4F5F7] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifPublish}
                      onChange={(e) => setNotifPublish(e.target.checked)}
                      className="accent-[#F4F5F7]"
                    />
                    Publish prioritized in-app alerts directly to Firestore Notifications
                  </label>
                </div>
              )}

              {/* CEO AI ASSISTANT INPUTS */}
              {selectedSlug === 'ceo_assistant' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {[
                      'Give me today’s revenue, pending payments, net profit, and top 3 priorities.',
                      'Which projects or leads are stalled right now and what should I do first?',
                      'Summarize pending CEO approvals and team capacity.',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCeoQuestion(preset)}
                        className="px-3 py-1.5 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.10] rounded-md text-xs text-[#A1A8B6] hover:text-[#F4F5F7] text-left cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={3}
                    value={ceoQuestion}
                    onChange={(e) => setCeoQuestion(e.target.value)}
                    placeholder="Ask anything about Motionexa’s live KPIs, revenue, pipeline, projects, or hiring..."
                    className="w-full px-3.5 py-2.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                  />
                </div>
              )}

              <div className="pt-2 flex items-center justify-between gap-4">
                <span className="text-xs text-[#7B8494]">
                  Model: <span className="font-mono text-[#E5E8EE]">gemini-4-hydrogen</span> (server-side)
                </span>
                <button
                  type="submit"
                  disabled={running}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  {running ? 'Running Gemini Agent...' : 'Run Agent'}
                </button>
              </div>
            </form>

            {/* Live Structured Output Panel */}
            {lastResult && (
              <div className="mt-5 p-5 bg-[#090A0C] border border-white/[0.13] rounded-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                  <div className="flex items-center gap-2 text-emerald-400 text-sm font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{lastResult.agentName} completed</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#7B8494] tabular-nums">
                    {lastResult.totalTokens} tokens · {lastResult.durationMs}ms · attempt {lastResult.attempts}
                  </span>
                </div>

                <p className="text-sm text-[#F4F5F7] leading-relaxed">{lastResult.outputSummary}</p>

                {lastResult.createdApprovalIds.length > 0 && (
                  <div className="p-3 bg-[#13161B] border border-white/[0.16] rounded-lg flex items-center justify-between gap-3 text-xs text-[#E5E8EE]">
                    <span>
                      {lastResult.createdApprovalIds.length} sensitive action(s) queued for CEO approval.
                    </span>
                    <button
                      type="button"
                      onClick={() => setSection('approvals')}
                      className="font-semibold underline hover:text-[#F4F5F7] cursor-pointer"
                    >
                      Review Approvals
                    </button>
                  </div>
                )}

                <pre className="p-3.5 bg-[#0E1014] border border-white/[0.08] rounded-lg text-xs font-mono text-[#A1A8B6] overflow-x-auto max-h-80 whitespace-pre-wrap">
                  {JSON.stringify(lastResult.structuredResult, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* APPROVALS QUEUE VIEW */}
      {section === 'approvals' && (
        <div className="space-y-4">
          {decisionNotice && (
            <div className="p-3.5 bg-[#13161B] border border-emerald-500/40 rounded-lg text-sm text-emerald-300 flex items-center justify-between">
              <span>{decisionNotice}</span>
              <button type="button" onClick={() => setDecisionNotice(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {decisionError && (
            <div className="p-4 bg-[#1B1F27] border border-white/[0.20] rounded-lg text-sm text-[#F4F5F7] space-y-2">
              <p>{decisionError}</p>
              {decisionDiagnostic && (
                <div className="pt-2 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono text-[#A1A8B6]">
                  {decisionDiagnostic.requestId && (
                    <span>Request ID: {decisionDiagnostic.requestId}</span>
                  )}
                  {decisionDiagnostic.uid && <span>UID: {decisionDiagnostic.uid}</span>}
                  {decisionDiagnostic.detectedRole && (
                    <span>Role: {decisionDiagnostic.detectedRole}</span>
                  )}
                  {decisionDiagnostic.operation && (
                    <span>Operation: {decisionDiagnostic.operation}</span>
                  )}
                  {decisionDiagnostic.collection && (
                    <span>
                      Collection: {decisionDiagnostic.collection}
                      {decisionDiagnostic.docId ? `/${decisionDiagnostic.docId}` : ''}
                    </span>
                  )}
                  {decisionDiagnostic.errorCode && (
                    <span>Error Code: {decisionDiagnostic.errorCode}</span>
                  )}
                </div>
              )}
            </div>
          )}

          {approvals.length === 0 ? (
            <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-12 text-center">
              <ShieldCheck className="w-8 h-8 text-[#E5E8EE] mx-auto mb-3" />
              <p className="text-base font-medium text-[#F4F5F7]">No approval requests yet</p>
              <p className="mt-1 text-sm text-[#A1A8B6] max-w-md mx-auto">
                Whenever an AI agent drafts external outreach, recommends an editor hire/assignment, prepares a client quote, or checks final delivery release, it queues here for CEO sign-off.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {approvals.map((apr) => {
                const canDecide =
                  profile.role === 'ceo' && (apr.status === 'pending' || apr.status === 'approved');
                return (
                  <div
                    key={apr.id}
                    className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#7B8494]">
                          <span className="text-[#E5E8EE]">{apr.agentSlug}</span>
                          <span>·</span>
                          <span>{apr.actionType}</span>
                          <span>·</span>
                          <span
                            className={
                              apr.status === 'executed'
                                ? 'text-emerald-400'
                                : apr.status === 'rejected'
                                ? 'text-red-300'
                                : 'text-amber-300'
                            }
                          >
                            {apr.status.toUpperCase()}
                          </span>
                          <span>·</span>
                          <span>{formatTs(apr.createdAt)}</span>
                        </div>
                        <h3 className="mt-1 font-display text-base font-semibold text-[#F4F5F7]">
                          {apr.title}
                        </h3>
                        <p className="mt-1 text-xs text-[#A1A8B6]">{apr.summary}</p>
                      </div>
                    </div>

                    {apr.payloadPreview && (
                      <pre className="p-3 bg-[#090A0C] border border-white/[0.08] rounded-lg text-xs font-mono text-[#A1A8B6] overflow-x-auto max-h-48 whitespace-pre-wrap">
                        {apr.payloadPreview}
                      </pre>
                    )}

                    {apr.decisionNote && (
                      <p className="text-xs text-[#E5E8EE] border-t border-white/[0.07] pt-2">
                        Decision note: {apr.decisionNote}
                      </p>
                    )}

                    {canDecide && (
                      <div className="pt-3 border-t border-white/[0.07] flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                        <input
                          type="text"
                          value={decisionNotes[apr.id] || ''}
                          onChange={(e) =>
                            setDecisionNotes((prev) => ({ ...prev, [apr.id]: e.target.value }))
                          }
                          placeholder="Optional CEO decision note..."
                          className="flex-1 px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={decidingId === apr.id}
                            onClick={() => handleDecision(apr, 'approve')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] font-semibold text-xs rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {apr.status === 'approved' ? 'Retry Execution' : 'Approve & Execute'}
                          </button>
                          <button
                            type="button"
                            disabled={decidingId === apr.id}
                            onClick={() => handleDecision(apr, 'reject')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#090A0C] hover:bg-[#1B1F27] disabled:opacity-50 border border-white/[0.13] text-[#F4F5F7] text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TASK EXECUTION HISTORY & USAGE LOGS */}
      {section === 'history' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: 'Logged Executions', value: String(tasks.length) },
              {
                label: 'Completed / Queued',
                value: String(
                  tasks.filter((t) => t.status === 'completed' || t.status === 'awaiting_approval').length
                ),
              },
              {
                label: 'Blocked / Failed',
                value: String(
                  tasks.filter((t) => t.status === 'failed' || t.status === 'blocked_paused').length
                ),
              },
              { label: 'Total Tokens Used', value: totalTokensUsed.toLocaleString('en-US') },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4"
              >
                <p className="text-xs text-[#A1A8B6]">{stat.label}</p>
                <p className="mt-1.5 font-mono text-xl font-semibold text-[#E5E8EE] tabular-nums">
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          <div className="bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden">
            {tasks.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#A1A8B6]">
                No AI agent tasks logged yet. Activate an agent and run a task in the Agent Runner tab.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.07]">
                {tasks.map((task) => (
                  <div key={task.id} className="p-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[#E5E8EE] font-semibold">{task.agentSlug}</span>
                        <span className="text-[#5E6675]">·</span>
                        <span className="text-[#F4F5F7]">{task.actionType}</span>
                        <span className="text-[#5E6675]">·</span>
                        <span
                          className={
                            task.status === 'completed'
                              ? 'text-emerald-400'
                              : task.status === 'awaiting_approval'
                              ? 'text-amber-300'
                              : 'text-red-300'
                          }
                        >
                          {task.status.toUpperCase()}
                        </span>
                      </div>
                      <span className="text-[#7B8494] inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3" />
                        {formatTs(task.createdAt)}
                      </span>
                    </div>

                    <p className="text-xs text-[#7B8494]">Input: {task.inputSummary}</p>
                    {task.outputSummary && (
                      <p className="text-sm text-[#F4F5F7]/95 leading-relaxed">{task.outputSummary}</p>
                    )}
                    {task.errorMessage && (
                      <p className="text-xs text-red-300">Error: {task.errorMessage}</p>
                    )}
                    <p className="text-[11px] font-mono text-[#5E6675] tabular-nums">
                      Model: {task.modelUsed} · Tokens: {task.promptTokens} in / {task.outputTokens} out ({task.totalTokens} total) · {task.durationMs}ms · Attempts: {task.attempts}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
