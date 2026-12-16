import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  FolderKanban,
  Gauge,
  Layers,
  Loader2,
  Mail,
  MessageSquare,
  OctagonX,
  PauseCircle,
  Play,
  PlayCircle,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Target,
  UserSearch,
} from 'lucide-react';
import type {
  AutomationDashboardPayload,
  LiveAutomationControl,
} from '../../lib/automationApi';
import type {
  AutomationModuleKey,
  AutomationRunRecord,
  AutomationState,
  ClientRecord,
  EditorApplicationRecord,
  EditorCandidateRecord,
  LeadRecord,
  OsTab,
  OutreachMessageRecord,
  ProspectResearchRecord,
  ResearchJobRecord,
  ResearchSourceRecord,
  SuppressionEntryRecord,
} from '../../types/os';

interface AutomationDashboardProps {
  automationDashboard: AutomationDashboardPayload | null;
  automationRuns: AutomationRunRecord[];
  leads: LeadRecord[];
  prospectResearch: ProspectResearchRecord[];
  researchJobs: ResearchJobRecord[];
  researchSources: ResearchSourceRecord[];
  outreachMessages: OutreachMessageRecord[];
  suppressionList: SuppressionEntryRecord[];
  clients: ClientRecord[];
  editorCandidates: EditorCandidateRecord[];
  editorApplications: EditorApplicationRecord[];
  loading: boolean;
  busyModule: AutomationModuleKey | 'ALL' | 'BOTH' | null;
  onRefresh: () => Promise<void>;
  onStartModule: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onStartBoth: () => Promise<{ ok: boolean; message: string }>;
  onStopModule: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onStopAll: () => Promise<{ ok: boolean; message: string }>;
  onToggleEmailOutreach: (paused: boolean) => Promise<{ ok: boolean; message: string }>;
  onToggleStrategy: (strategyId: string, enabled: boolean) => Promise<void>;
  onSendGmailTest: (targetEmail?: string) => Promise<{ ok: boolean; message: string }>;
  onSaveConfig: (
    moduleKey: AutomationModuleKey,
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
    }>
  ) => Promise<{ ok: boolean; message: string }>;
  onNavigateTab: (tab: OsTab) => void;
}

interface ModuleMeta {
  key: AutomationModuleKey;
  buttonLabel: string;
  stopLabel: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  hasTargeting: boolean;
  hasSkills: boolean;
  hasOutreachGates: boolean;
}

const MODULE_DEFINITIONS: ModuleMeta[] = [
  {
    key: 'leads',
    buttonLabel: 'AUTOMATE LEADS',
    stopLabel: 'STOP LEADS',
    title: 'Client Acquisition (40 Methods)',
    description:
      'Runs autonomously across 40 adaptive strategies, verifies websites & public emails, qualifies & saves CRM leads, sends personalized Gmail outreach immediately when connected, and manages 2-step follow-ups.',
    icon: Target,
    hasTargeting: true,
    hasSkills: false,
    hasOutreachGates: true,
  },
  {
    key: 'hiring',
    buttonLabel: 'AUTOMATE HIRING',
    stopLabel: 'STOP HIRING',
    title: 'Editor Recruitment (30 Methods)',
    description:
      'Runs autonomously across 30 adaptive portfolio discovery strategies, inspects showreels, scores candidates, sends/queues freelance invitations, and evaluates Careers applications & test edits.',
    icon: UserSearch,
    hasTargeting: false,
    hasSkills: true,
    hasOutreachGates: true,
  },
  {
    key: 'client_communication',
    buttonLabel: 'AUTOMATE CLIENT COMMUNICATION',
    stopLabel: 'STOP COMMUNICATION',
    title: 'Client Communication',
    description:
      'Syncs live Gmail and official Meta Instagram replies, tracks follow-ups, and prepares contextual AI responses for new website inquiries and active clients.',
    icon: MessageSquare,
    hasTargeting: false,
    hasSkills: false,
    hasOutreachGates: true,
  },
  {
    key: 'project_management',
    buttonLabel: 'AUTOMATE PROJECT MANAGEMENT',
    stopLabel: 'STOP PROJECTS',
    title: 'Project Management',
    description:
      'Monitors active production deadlines, unassigned projects, payment blockers, and revision caps, emitting prioritized CEO alerts on schedule.',
    icon: FolderKanban,
    hasTargeting: false,
    hasSkills: false,
    hasOutreachGates: false,
  },
];

function formatDateTime(iso: string): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function AutomationDashboard({
  automationDashboard,
  automationRuns,
  leads,
  prospectResearch,
  researchJobs,
  researchSources,
  outreachMessages,
  suppressionList,
  clients,
  editorCandidates,
  editorApplications,
  loading,
  busyModule,
  onRefresh,
  onStartModule,
  onStartBoth,
  onStopModule,
  onStopAll,
  onToggleEmailOutreach,
  onToggleStrategy,
  onSendGmailTest,
  onSaveConfig,
  onNavigateTab,
}: AutomationDashboardProps) {
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [editingKey, setEditingKey] = useState<AutomationModuleKey | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [strategyTab, setStrategyTab] = useState<'client' | 'editor'>('client');
  const [strategyCategoryFilter, setStrategyCategoryFilter] = useState<string>('ALL');
  const [togglingEmail, setTogglingEmail] = useState(false);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [testTargetEmail, setTestTargetEmail] = useState('contact.motionexa@gmail.com');

  const [draftConfig, setDraftConfig] = useState({
    autoSendGmail: true,
    allowInstagramReplies: false,
    dailyResearchLimit: 12,
    dailyOutreachLimit: 25,
    minQualifyScore: 55,
    intervalMinutes: 30,
    targetIndustry: '',
    targetCountry: '',
    requiredSkills: '',
  });

  function openConfigEditor(ctrl: LiveAutomationControl) {
    if (editingKey === ctrl.moduleKey) {
      setEditingKey(null);
      return;
    }
    setDraftConfig({
      autoSendGmail: ctrl.autoSendGmail,
      allowInstagramReplies: ctrl.allowInstagramReplies,
      dailyResearchLimit: ctrl.dailyResearchLimit,
      dailyOutreachLimit: ctrl.dailyOutreachLimit,
      minQualifyScore: ctrl.minQualifyScore,
      intervalMinutes: ctrl.intervalMinutes,
      targetIndustry: ctrl.targetIndustry,
      targetCountry: ctrl.targetCountry,
      requiredSkills: ctrl.requiredSkills,
    });
    setEditingKey(ctrl.moduleKey);
  }

  async function handleSaveModuleConfig(moduleKey: AutomationModuleKey) {
    setSavingConfig(true);
    setBanner(null);
    const res = await onSaveConfig(moduleKey, draftConfig);
    setSavingConfig(false);
    setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
    if (res.ok) setEditingKey(null);
  }

  async function handleStart(moduleKey: AutomationModuleKey) {
    setBanner(null);
    const res = await onStartModule(moduleKey);
    setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
  }

  async function handleStartBothClick() {
    setBanner(null);
    const res = await onStartBoth();
    setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
  }

  async function handleStop(moduleKey: AutomationModuleKey) {
    setBanner(null);
    const res = await onStopModule(moduleKey);
    setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
  }

  async function handleStopAll() {
    setBanner(null);
    const res = await onStopAll();
    setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
  }

  async function handleEmailPauseToggle() {
    setTogglingEmail(true);
    setBanner(null);
    const nextPaused = !Boolean(automationDashboard?.emailOutreachPaused);
    const res = await onToggleEmailOutreach(nextPaused);
    setTogglingEmail(false);
    setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
  }

  async function handleSendTestEmail() {
    setSendingTestEmail(true);
    setBanner(null);
    const res = await onSendGmailTest(testTargetEmail.trim() || undefined);
    setSendingTestEmail(false);
    setBanner({ kind: res.ok ? 'success' : 'error', text: res.message });
  }

  // Real database-backed Part 9 metrics computed directly from Firestore collections + server telemetry
  const dbMetrics = useMemo(() => {
    const emailMessages = outreachMessages.filter((m) => m.channel === 'email');
    const outboundEmails = emailMessages.filter((m) => m.direction === 'outbound');
    const sentEmailsDb = outboundEmails.filter(
      (m) => (m.status === 'sent' || m.status === 'delivered') && Boolean(m.providerMessageId)
    ).length;
    const failedEmailsDb = outboundEmails.filter((m) => m.status === 'failed').length;
    const draftEmailsDb = outboundEmails.filter(
      (m) => m.status === 'draft' || m.status === 'pending_approval'
    ).length;
    const repliesDb = emailMessages.filter(
      (m) => m.direction === 'inbound' || m.status === 'replied'
    ).length;
    const interestedLeadsDb = leads.filter(
      (l) => l.outreachStatus === 'REPLIED' || l.outreachStatus === 'CONVERTED' || l.outreachStatus === 'APPROVED'
    ).length;
    const verifiedEmailsDb = prospectResearch.filter(
      (p) => p.contactVerificationStatus === 'verified_public'
    ).length;
    const unsubscribesDb = suppressionList.filter(
      (s) => s.reason === 'unsubscribe_reply'
    ).length;
    const followUpsDb = outboundEmails.filter(
      (m) =>
        (m.idempotencyKey || '').startsWith('auto_fu') &&
        (m.status === 'sent' || m.status === 'delivered')
    ).length;

    const clientJobsDb = researchJobs.filter((j) => j.jobType === 'client_discovery').length;
    const editorJobsDb = researchJobs.filter((j) => j.jobType === 'editor_recruitment').length;
    const clientSourcesDb = researchSources.filter((s) => s.jobType === 'client_discovery').length;
    const editorSourcesDb = researchSources.filter((s) => s.jobType === 'editor_recruitment').length;

    const qualifiedCandidatesDb = editorCandidates.filter(
      (c) => c.researchStatus === 'shortlisted' || c.researchStatus === 'invited' || c.score >= 55
    ).length;
    const invitesSentDb = outreachMessages.filter(
      (m) =>
        (m.linkedEntityType === 'editor_candidate' || m.linkedEntityType === 'editor_application') &&
        m.status === 'sent'
    ).length;
    const testEditsAssignedDb = editorApplications.filter(
      (a) => a.stage === 'test_edit' || a.stage === 'interview' || a.stage === 'hired'
    ).length;
    const testEditsCompletedDb = editorApplications.filter(
      (a) => a.stage === 'interview' || a.stage === 'hired'
    ).length;
    const approvedFreelanceEditorsDb = editorApplications.filter(
      (a) => a.stage === 'hired'
    ).length;

    const gt = automationDashboard?.gmailTelemetry;
    return {
      // Client acquisition
      clientJobsTotal: Math.max(clientJobsDb, automationDashboard?.controls.leads.totalRuns ?? 0),
      clientQueriesExecuted: automationDashboard?.totals.clientQueriesExecuted ?? 0,
      clientStrategiesUsed: automationDashboard?.totals.clientStrategiesUsed ?? 0,
      clientStrategiesTotal: automationDashboard?.totals.clientStrategiesTotal ?? 40,
      prospectsDiscovered: Math.max(prospectResearch.length, automationDashboard?.totals.leadsDiscovered ?? 0),
      clientSourcesVerified: Math.max(clientSourcesDb, automationDashboard?.totals.sourcesVerified ?? 0),
      qualifiedProspects: prospectResearch.filter((p) => p.score >= 55).length,
      leadsSavedInCrm: leads.length,
      clientsConverted: clients.length,
      // Gmail outreach reporting
      verifiedEmailsFound: Math.max(verifiedEmailsDb, gt?.verifiedBusinessEmailsFound ?? 0),
      emailsSent: Math.max(sentEmailsDb, gt?.emailsSentCount ?? 0),
      emailsFailed: Math.max(failedEmailsDb, gt?.emailsFailedCount ?? 0),
      emailsSavedAsDrafts: Math.max(draftEmailsDb, gt?.emailsSavedAsDraftsCount ?? 0),
      repliesReceived: Math.max(repliesDb, gt?.repliesReceivedCount ?? 0),
      interestedResponses: Math.max(interestedLeadsDb, gt?.interestedResponsesCount ?? 0),
      unsubscribesDetected: Math.max(unsubscribesDb, gt?.unsubscribesDetectedCount ?? 0),
      followUpsSent: Math.max(followUpsDb, gt?.followUpsSentCount ?? 0),
      gmailErrorsCount: gt?.gmailErrorsCount ?? 0,
      // Editor recruitment
      editorJobsTotal: Math.max(editorJobsDb, automationDashboard?.controls.hiring.totalRuns ?? 0),
      editorStrategiesUsed: automationDashboard?.totals.editorStrategiesUsed ?? 0,
      editorStrategiesTotal: automationDashboard?.totals.editorStrategiesTotal ?? 30,
      portfoliosDiscovered: Math.max(editorCandidates.length, automationDashboard?.totals.editorsDiscovered ?? 0),
      portfoliosVerified: Math.max(editorSourcesDb, editorCandidates.length),
      candidatesQualified: qualifiedCandidatesDb,
      invitesSent: invitesSentDb,
      applicationsReceived: editorApplications.length,
      testEditsAssigned: testEditsAssignedDb,
      testEditsCompleted: testEditsCompletedDb,
      approvedFreelanceEditors: approvedFreelanceEditorsDb,
    };
  }, [
    automationDashboard,
    leads,
    prospectResearch,
    researchJobs,
    researchSources,
    outreachMessages,
    suppressionList,
    clients,
    editorCandidates,
    editorApplications,
  ]);

  const combinedRuns = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        executionId?: string;
        moduleKey: AutomationModuleKey;
        status: string;
        trigger: string;
        summary: string;
        errorMessage: string;
        startedAt: string;
        finishedAt: string;
        durationMs?: number;
        retries?: number;
        strategyName?: string;
        providerUsed?: string;
      }
    >();
    for (const r of automationDashboard?.recentRuns || []) {
      map.set(r.id, r);
    }
    for (const r of automationRuns) {
      if (!map.has(r.id)) {
        map.set(r.id, r);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => Date.parse(b.startedAt || '0') - Date.parse(a.startedAt || '0'))
      .slice(0, 25);
  }, [automationDashboard?.recentRuns, automationRuns]);

  const failedRuns = useMemo(
    () => combinedRuns.filter((r) => r.status === 'failed' || Boolean(r.errorMessage)),
    [combinedRuns]
  );

  const activeStrategies =
    strategyTab === 'client'
      ? automationDashboard?.strategies?.client || []
      : automationDashboard?.strategies?.editor || [];

  const strategyCategories = useMemo(() => {
    const cats = Array.from(new Set(activeStrategies.map((s) => s.category)));
    return ['ALL', ...cats];
  }, [activeStrategies]);

  const filteredStrategies = useMemo(() => {
    if (strategyCategoryFilter === 'ALL') return activeStrategies;
    return activeStrategies.filter((s) => s.category === strategyCategoryFilter);
  }, [activeStrategies, strategyCategoryFilter]);

  const activeRecommendations =
    strategyTab === 'client'
      ? automationDashboard?.strategies?.clientRecommendations || []
      : automationDashboard?.strategies?.editorRecommendations || [];

  const totals = automationDashboard?.totals;
  const quota = automationDashboard?.quota;
  const integrations = automationDashboard?.integrations;
  const worker = automationDashboard?.workerRuntime;
  const emailPaused = Boolean(automationDashboard?.emailOutreachPaused);
  const leadsRunning = automationDashboard?.controls.leads.status === 'RUNNING';
  const hiringRunning = automationDashboard?.controls.hiring.status === 'RUNNING';

  return (
    <div className="space-y-6">
      {/* Header + Master Command Bar (AUTOMATE LEADS, STOP LEADS, AUTOMATE HIRING, STOP HIRING, AUTOMATE BOTH, STOP ALL) */}
      <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#F4F5F7]" />
              <h1 className="font-display text-xl font-extrabold tracking-tight text-[#F4F5F7]">
                Autonomous Acquisition &amp; Recruitment Engine
              </h1>
              <span className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.10] text-[11px] font-mono text-[#A1A8B6]">
                70 ADAPTIVE STRATEGIES · ₹0 FREE TIER
              </span>
              {worker?.backgroundWorkerActive && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-mono text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  SERVER WORKER ACTIVE
                </span>
              )}
            </div>
            <p className="text-sm text-[#A1A8B6] max-w-4xl leading-relaxed">
              Persistent backend scheduler &amp; adaptive planner running independently of open browser tabs.
              Verified leads save to CRM even while Gmail/Instagram are disconnected, and verified public business emails send immediately via{' '}
              <strong className="text-[#F4F5F7]">contact.motionexa@gmail.com</strong> when Gmail is connected and not paused.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0E1014] hover:bg-[#1B1F27] border border-white/[0.10] text-xs font-medium text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg transition-colors cursor-pointer self-start xl:self-center shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Live State
          </button>
        </div>

        {/* Dedicated Master Controls (Part 7) */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-white/[0.06]">
          <button
            type="button"
            disabled={busyModule !== null || leadsRunning}
            onClick={() => void handleStart('leads')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#F4F5F7] hover:bg-white text-[#090A0C] text-xs font-bold tracking-wide rounded-lg transition-colors cursor-pointer disabled:opacity-45"
          >
            {busyModule === 'leads' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            AUTOMATE LEADS
          </button>

          <button
            type="button"
            disabled={busyModule !== null || !leadsRunning}
            onClick={() => void handleStop('leads')}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0E1014] hover:bg-red-500/15 border border-white/[0.12] hover:border-red-500/35 text-xs font-semibold text-[#F4F5F7] rounded-lg transition-colors cursor-pointer disabled:opacity-40"
          >
            <Square className="w-3 h-3 fill-current" />
            STOP LEADS
          </button>

          <button
            type="button"
            disabled={busyModule !== null || hiringRunning}
            onClick={() => void handleStart('hiring')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#F4F5F7] hover:bg-white text-[#090A0C] text-xs font-bold tracking-wide rounded-lg transition-colors cursor-pointer disabled:opacity-45"
          >
            {busyModule === 'hiring' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            AUTOMATE HIRING
          </button>

          <button
            type="button"
            disabled={busyModule !== null || !hiringRunning}
            onClick={() => void handleStop('hiring')}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0E1014] hover:bg-red-500/15 border border-white/[0.12] hover:border-red-500/35 text-xs font-semibold text-[#F4F5F7] rounded-lg transition-colors cursor-pointer disabled:opacity-40"
          >
            <Square className="w-3 h-3 fill-current" />
            STOP HIRING
          </button>

          <div className="h-5 w-px bg-white/[0.10] mx-1 hidden sm:block" />

          <button
            type="button"
            disabled={busyModule !== null}
            onClick={() => void handleStartBothClick()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-200 text-xs font-bold tracking-wide rounded-lg transition-colors cursor-pointer disabled:opacity-45"
          >
            {busyModule === 'BOTH' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            AUTOMATE BOTH
          </button>

          <button
            type="button"
            disabled={busyModule !== null}
            onClick={() => void handleStopAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-red-600/20 hover:bg-red-600/30 border border-red-500/45 text-red-200 text-xs font-bold tracking-wide rounded-lg transition-colors cursor-pointer disabled:opacity-45"
          >
            {busyModule === 'ALL' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <OctagonX className="w-3.5 h-3.5" />}
            STOP ALL
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`flex items-start gap-2.5 px-4 py-3 rounded-xl text-xs border ${
            banner.kind === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
              : 'bg-red-500/10 border-red-500/25 text-red-200'
          }`}
        >
          {banner.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
          )}
          <span className="leading-relaxed">{banner.text}</span>
        </div>
      )}

      {/* PART 9 — REAL DATABASE-BACKED METRICS: Client Acquisition + Editor Recruitment + Automation Health */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* 1. Client Acquisition Real Metrics */}
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#F4F5F7] flex items-center gap-2">
              <Target className="w-4 h-4 text-[#A1A8B6]" />
              Client Acquisition (Live DB)
            </h2>
            <span className="text-[11px] font-mono text-[#6F7787]">
              {dbMetrics.clientStrategiesUsed}/{dbMetrics.clientStrategiesTotal} methods used
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: 'Jobs Run', value: dbMetrics.clientJobsTotal },
              { label: 'Queries', value: dbMetrics.clientQueriesExecuted },
              { label: 'Sources Verified', value: dbMetrics.clientSourcesVerified },
              { label: 'Prospects Found', value: dbMetrics.prospectsDiscovered },
              { label: 'Qualified', value: dbMetrics.qualifiedProspects },
              { label: 'Leads in CRM', value: dbMetrics.leadsSavedInCrm },
              { label: 'Drafts Saved', value: dbMetrics.emailsSavedAsDrafts },
              { label: 'Emails Sent', value: dbMetrics.emailsSent },
              { label: 'Clients Won', value: dbMetrics.clientsConverted },
            ].map((m) => (
              <div key={m.label} className="bg-[#0E1014] border border-white/[0.06] rounded-lg p-2.5">
                <p className="text-[10px] text-[#6F7787] truncate">{m.label}</p>
                <p className="mt-1 font-mono text-base font-bold text-[#F4F5F7]">{m.value}</p>
              </div>
            ))}
          </div>
        </div>

        {/* 2. Editor Recruitment Real Metrics */}
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#F4F5F7] flex items-center gap-2">
              <UserSearch className="w-4 h-4 text-[#A1A8B6]" />
              Editor Recruitment (Live DB)
            </h2>
            <span className="text-[11px] font-mono text-[#6F7787]">
              {dbMetrics.editorStrategiesUsed}/{dbMetrics.editorStrategiesTotal} methods used
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: 'Jobs Run', value: dbMetrics.editorJobsTotal },
              { label: 'Portfolios', value: dbMetrics.portfoliosDiscovered },
              { label: 'Verified', value: dbMetrics.portfoliosVerified },
              { label: 'Qualified', value: dbMetrics.candidatesQualified },
              { label: 'Invites Sent', value: dbMetrics.invitesSent },
              { label: 'Applications', value: dbMetrics.applicationsReceived },
              { label: 'Test Assigned', value: dbMetrics.testEditsAssigned },
              { label: 'Test Passed', value: dbMetrics.testEditsCompleted },
              { label: 'Approved Pool', value: dbMetrics.approvedFreelanceEditors },
            ].map((m) => (
              <div key={m.label} className="bg-[#0E1014] border border-white/[0.06] rounded-lg p-2.5">
                <p className="text-[10px] text-[#6F7787] truncate">{m.label}</p>
                <p className="mt-1 font-mono text-base font-bold text-[#F4F5F7]">{m.value}</p>
              </div>
            ))}
          </div>
        </div>

        {/* 3. Automation Health & Free-Tier Quota */}
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#F4F5F7] flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#A1A8B6]" />
              Automation Health (₹0 Guard)
            </h2>
            <span className="text-[11px] font-mono text-[#6F7787]">
              {totals?.activeModulesCount ?? 0}/4 RUNNING
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              {
                label: 'Free Quota Left',
                value: `${quota?.dailyConservationLimit.remainingToday ?? 0}/${quota?.dailyConservationLimit.maxPerDay ?? 25}`,
              },
              { label: 'Cache Hits', value: quota?.cacheStats.hitsSaved ?? 0 },
              { label: 'Avg Duration', value: formatDuration(totals?.avgExecutionDurationMs) },
              { label: 'Total Retries', value: totals?.totalRetries ?? 0 },
              { label: 'Failed Jobs', value: totals?.failedTasksCount ?? 0 },
              { label: 'Outbox Queue', value: worker?.pendingOutboxCount ?? 0 },
            ].map((m) => (
              <div key={m.label} className="bg-[#0E1014] border border-white/[0.06] rounded-lg p-2.5">
                <p className="text-[10px] text-[#6F7787] truncate">{m.label}</p>
                <p className="mt-1 font-mono text-base font-bold text-[#F4F5F7]">{m.value}</p>
              </div>
            ))}
          </div>
          <div className="space-y-1.5 pt-1">
            {(quota?.providers || []).map((p) => (
              <div key={p.id} className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-[#A1A8B6] truncate pr-2">{p.name}</span>
                <span
                  className={
                    p.status === 'CONNECTED' || p.status === 'AVAILABLE_FALLBACK'
                      ? 'text-emerald-300 shrink-0'
                      : p.status === 'QUOTA_EXHAUSTED'
                      ? 'text-amber-300 shrink-0'
                      : 'text-[#6F7787] shrink-0'
                  }
                >
                  {p.status} ({p.requestsToday})
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* INSTANT AUTOMATIC GMAIL OUTREACH PANEL + INDEPENDENT PAUSE + LIVE TEST EMAIL */}
      <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Mail className="w-4 h-4 text-[#F4F5F7]" />
              <h2 className="font-display text-sm font-bold text-[#F4F5F7]">
                Instant Automatic Gmail Outreach ({integrations?.gmailEmail || 'contact.motionexa@gmail.com'})
              </h2>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                  integrations?.gmailConnected
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-white/[0.06] text-[#A1A8B6] border-white/[0.12]'
                }`}
              >
                GMAIL: {integrations?.gmailStatus || 'NOT_CONNECTED'}
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                  emailPaused
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                }`}
              >
                AUTO-SEND: {emailPaused ? 'PAUSED BY CEO' : 'AUTHORIZED'}
              </span>
            </div>
            <p className="text-xs text-[#A1A8B6]">
              Only sends to verified public business emails (never guessed or suppressed). When Gmail is disconnected or paused, personalized outreach saves safely as DRAFT and is never reported as SENT.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={togglingEmail}
              onClick={() => void handleEmailPauseToggle()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                emailPaused
                  ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-200'
                  : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/35 text-amber-200'
              }`}
            >
              {togglingEmail ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : emailPaused ? (
                <PlayCircle className="w-3.5 h-3.5" />
              ) : (
                <PauseCircle className="w-3.5 h-3.5" />
              )}
              {emailPaused ? 'Resume Instant Email Sending' : 'Pause Automatic Email Sending'}
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('settings')}
              className="px-3 py-2 bg-[#0E1014] hover:bg-[#1B1F27] border border-white/[0.10] text-xs font-medium text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg cursor-pointer"
            >
              Gmail / Meta Settings
            </button>
          </div>
        </div>

        {/* Instant Gmail Reporting Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
          {[
            { label: 'Verified Emails', value: dbMetrics.verifiedEmailsFound },
            { label: 'Emails Sent', value: dbMetrics.emailsSent },
            { label: 'Saved as Drafts', value: dbMetrics.emailsSavedAsDrafts },
            { label: 'Failed Sends', value: dbMetrics.emailsFailed },
            { label: 'Replies Synced', value: dbMetrics.repliesReceived },
            { label: 'Interested', value: dbMetrics.interestedResponses },
            { label: 'Unsubscribes', value: dbMetrics.unsubscribesDetected },
            { label: 'Follow-Ups Sent', value: dbMetrics.followUpsSent },
          ].map((item) => (
            <div key={item.label} className="bg-[#0E1014] border border-white/[0.06] rounded-lg p-2.5">
              <p className="text-[10px] text-[#6F7787] truncate">{item.label}</p>
              <p className="mt-1 font-mono text-base font-bold text-[#F4F5F7]">{item.value}</p>
            </div>
          ))}
        </div>

        {/* Live Gmail Test Email Verification Row */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-2 border-t border-white/[0.06]">
          <span className="text-xs font-medium text-[#A1A8B6] shrink-0">
            Live Gmail Send Verification:
          </span>
          <input
            type="email"
            value={testTargetEmail}
            onChange={(e) => setTestTargetEmail(e.target.value)}
            placeholder="contact.motionexa@gmail.com"
            className="flex-1 max-w-xs px-3 py-1.5 rounded-lg bg-[#0E1014] border border-white/[0.12] text-xs text-[#F4F5F7] font-mono"
          />
          <button
            type="button"
            disabled={sendingTestEmail}
            onClick={() => void handleSendTestEmail()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-white text-[#090A0C] text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            {sendingTestEmail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Send Live Test Email
          </button>
          {automationDashboard?.gmailTelemetry?.lastTestEmailMessageId && (
            <span className="text-[11px] font-mono text-emerald-300">
              Verified ID: {automationDashboard.gmailTelemetry.lastTestEmailMessageId}
            </span>
          )}
          {automationDashboard?.gmailTelemetry?.lastTestEmailError && (
            <span className="text-[11px] font-mono text-amber-300 truncate max-w-md">
              {automationDashboard.gmailTelemetry.lastTestEmailError}
            </span>
          )}
        </div>
      </div>

      {/* 4 Dedicated Module Control Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {MODULE_DEFINITIONS.map((def) => {
          const Icon = def.icon;
          const ctrl = automationDashboard?.controls[def.key];
          const isStartingHere = busyModule === def.key;
          const state: AutomationState = isStartingHere ? 'STARTING' : ctrl?.status || 'OFF';
          const isEditing = editingKey === def.key;

          const stateStyle =
            state === 'RUNNING'
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
              : state === 'STARTING'
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
              : 'bg-white/[0.06] text-[#A1A8B6] border-white/[0.12]';

          return (
            <div
              key={def.key}
              className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[#0E1014] border border-white/[0.08] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-[#F4F5F7]" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display text-base font-bold text-[#F4F5F7]">
                        {def.title}
                      </h2>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] font-mono font-semibold border ${stateStyle}`}
                      >
                        {state === 'RUNNING' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        )}
                        {state === 'STARTING' && <Loader2 className="w-3 h-3 animate-spin" />}
                        {state}
                      </span>
                    </div>
                    <p className="text-xs text-[#A1A8B6] mt-1 leading-relaxed">
                      {def.description}
                    </p>
                  </div>
                </div>

                {/* Timestamps & Live Summary */}
                <div className="grid grid-cols-2 gap-2.5 bg-[#0E1014] border border-white/[0.06] rounded-lg p-3 text-[11px] font-mono">
                  <div>
                    <span className="text-[#6F7787] block">Last Execution</span>
                    <span className="text-[#F4F5F7]">{formatDateTime(ctrl?.lastRunAt || '')}</span>
                  </div>
                  <div>
                    <span className="text-[#6F7787] block">Next Scheduled</span>
                    <span className="text-[#F4F5F7]">
                      {state === 'RUNNING' ? formatDateTime(ctrl?.nextRunAt || '') : 'OFF (Paused)'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6F7787] block">Daily Limit Usage</span>
                    <span className="text-[#F4F5F7]">
                      Research {ctrl?.dailyResearchUsedToday ?? 0}/{ctrl?.dailyResearchLimit ?? 12} · Outreach{' '}
                      {ctrl?.dailyOutreachUsedToday ?? 0}/{ctrl?.dailyOutreachLimit ?? 25}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6F7787] block">Last Strategy / Interval</span>
                    <span className="text-[#F4F5F7] truncate block">
                      {ctrl?.lastStrategyName || `Every ${ctrl?.intervalMinutes ?? 30}m · ≥${ctrl?.minQualifyScore ?? 55}`}
                    </span>
                  </div>
                </div>

                {ctrl?.lastSummary && (
                  <p className="text-xs text-[#A1A8B6] bg-[#0E1014]/60 border border-white/[0.06] rounded-lg px-3 py-2 leading-relaxed">
                    {ctrl.lastSummary}
                  </p>
                )}

                {ctrl?.lastError && (
                  <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-200">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-400" />
                    <span>{ctrl.lastError}</span>
                  </div>
                )}

                {isEditing && ctrl && (
                  <div className="bg-[#0E1014] border border-white/[0.10] rounded-lg p-4 space-y-3">
                    <p className="text-xs font-semibold text-[#F4F5F7]">
                      Persistent Server Rules &amp; Daily Limits
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#A1A8B6]">Daily Research Cap</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={draftConfig.dailyResearchLimit}
                          onChange={(e) =>
                            setDraftConfig((s) => ({
                              ...s,
                              dailyResearchLimit: Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-white/[0.12] text-xs text-[#F4F5F7]"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#A1A8B6]">Daily Outreach Cap</span>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={draftConfig.dailyOutreachLimit}
                          onChange={(e) =>
                            setDraftConfig((s) => ({
                              ...s,
                              dailyOutreachLimit: Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-white/[0.12] text-xs text-[#F4F5F7]"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#A1A8B6]">Min Score (0-100)</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={draftConfig.minQualifyScore}
                          onChange={(e) =>
                            setDraftConfig((s) => ({
                              ...s,
                              minQualifyScore: Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-white/[0.12] text-xs text-[#F4F5F7]"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#A1A8B6]">Interval (mins)</span>
                        <input
                          type="number"
                          min={15}
                          max={1440}
                          value={draftConfig.intervalMinutes}
                          onChange={(e) =>
                            setDraftConfig((s) => ({
                              ...s,
                              intervalMinutes: Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-white/[0.12] text-xs text-[#F4F5F7]"
                        />
                      </label>
                    </div>

                    {def.hasTargeting && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <label className="space-y-1">
                          <span className="text-[11px] text-[#A1A8B6]">Preferred Industry Focus</span>
                          <input
                            type="text"
                            value={draftConfig.targetIndustry}
                            onChange={(e) =>
                              setDraftConfig((s) => ({ ...s, targetIndustry: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-white/[0.12] text-xs text-[#F4F5F7]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] text-[#A1A8B6]">Target Country / Region</span>
                          <input
                            type="text"
                            value={draftConfig.targetCountry}
                            onChange={(e) =>
                              setDraftConfig((s) => ({ ...s, targetCountry: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-white/[0.12] text-xs text-[#F4F5F7]"
                          />
                        </label>
                      </div>
                    )}

                    {def.hasSkills && (
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[#A1A8B6]">Required Editor Skills</span>
                        <input
                          type="text"
                          value={draftConfig.requiredSkills}
                          onChange={(e) =>
                            setDraftConfig((s) => ({ ...s, requiredSkills: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-white/[0.12] text-xs text-[#F4F5F7]"
                        />
                      </label>
                    )}

                    {def.hasOutreachGates && (
                      <label className="flex items-start gap-2.5 text-xs text-[#A1A8B6] cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={draftConfig.autoSendGmail}
                          onChange={(e) =>
                            setDraftConfig((s) => ({ ...s, autoSendGmail: e.target.checked }))
                          }
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="text-[#F4F5F7]">Instant automatic Gmail sending</strong>{' '}
                          (sends automatically via contact.motionexa@gmail.com to verified public business emails when Gmail is connected and not paused).
                        </span>
                      </label>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingKey(null)}
                        className="px-3 py-1.5 text-xs text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingConfig}
                        onClick={() => void handleSaveModuleConfig(def.key)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        Save Persistent Rules
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-white/[0.06]">
                <div className="flex items-center gap-2">
                  {state === 'OFF' ? (
                    <button
                      type="button"
                      disabled={busyModule !== null}
                      onClick={() => void handleStart(def.key)}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-[#F4F5F7] hover:bg-white text-[#090A0C] text-xs font-bold tracking-wide rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {def.buttonLabel}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleStop(def.key)}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-200 text-xs font-bold tracking-wide rounded-lg transition-colors cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      {def.stopLabel}
                    </button>
                  )}

                  {ctrl && (
                    <button
                      type="button"
                      onClick={() => openConfigEditor(ctrl)}
                      className="px-3 py-2 bg-[#0E1014] hover:bg-[#1B1F27] border border-white/[0.10] text-xs font-medium text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg transition-colors cursor-pointer"
                    >
                      {isEditing ? 'Close Rules' : 'Configure Rules'}
                    </button>
                  )}
                </div>

                {def.key === 'leads' && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('outreach')}
                    className="inline-flex items-center gap-1 text-xs text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Outreach Inbox
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ADAPTIVE RESEARCH PLANNER: 40 CLIENT METHODS + 30 EDITOR METHODS */}
      <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#F4F5F7] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#A1A8B6]" />
              Adaptive Discovery Strategy Planner (70 Configurable Methods)
            </h2>
            <p className="text-xs text-[#A1A8B6] mt-0.5">
              Learns which methods yield real verified contacts and portfolios, rotates angles automatically when duplicates appear, and prioritizes high-converting strategies.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setStrategyTab('client');
                setStrategyCategoryFilter('ALL');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                strategyTab === 'client'
                  ? 'bg-[#F4F5F7] text-[#090A0C] border-[#F4F5F7]'
                  : 'bg-[#0E1014] text-[#A1A8B6] border-white/[0.10]'
              }`}
            >
              40 Client Methods
            </button>
            <button
              type="button"
              onClick={() => {
                setStrategyTab('editor');
                setStrategyCategoryFilter('ALL');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                strategyTab === 'editor'
                  ? 'bg-[#F4F5F7] text-[#090A0C] border-[#F4F5F7]'
                  : 'bg-[#0E1014] text-[#A1A8B6] border-white/[0.10]'
              }`}
            >
              30 Editor Methods
            </button>
          </div>
        </div>

        {/* AI Planner Recommendations */}
        {activeRecommendations.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {activeRecommendations.map((rec) => (
              <div
                key={rec.strategyId}
                className="bg-[#0E1014] border border-white/[0.08] rounded-lg p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase text-emerald-300">
                    Recommended Next
                  </span>
                  <span className="text-[10px] font-mono text-[#6F7787] truncate">
                    {rec.category}
                  </span>
                </div>
                <p className="text-xs font-semibold text-[#F4F5F7] leading-snug">
                  {rec.strategyName}
                </p>
                <p className="text-[11px] text-[#A1A8B6] leading-snug">{rec.reason}</p>
              </div>
            ))}
          </div>
        )}

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {strategyCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setStrategyCategoryFilter(cat)}
              className={`px-2.5 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                strategyCategoryFilter === cat
                  ? 'bg-white/[0.12] text-[#F4F5F7] border-white/[0.22]'
                  : 'bg-[#0E1014] text-[#A1A8B6] border-white/[0.06] hover:text-[#F4F5F7]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Strategy Table */}
        <div className="max-h-96 overflow-y-auto border border-white/[0.06] rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0E1014] text-[11px] font-mono text-[#6F7787] sticky top-0">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Strategy</th>
                <th className="px-3 py-2 hidden md:table-cell">Category</th>
                <th className="px-3 py-2">Runs</th>
                <th className="px-3 py-2">Saved</th>
                <th className="px-3 py-2">Qual %</th>
                <th className="px-3 py-2 text-right">Enabled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filteredStrategies.map((s) => (
                <tr key={s.id} className="hover:bg-white/[0.02]">
                  <td className="px-3 py-2 font-mono text-[#6F7787]">{s.number}</td>
                  <td className="px-3 py-2">
                    <p className="font-medium text-[#F4F5F7]">{s.name}</p>
                    <p className="text-[11px] text-[#6F7787] line-clamp-1">{s.description}</p>
                  </td>
                  <td className="px-3 py-2 hidden md:table-cell text-[11px] text-[#A1A8B6]">
                    {s.category}
                  </td>
                  <td className="px-3 py-2 font-mono text-[#A1A8B6]">{s.performance.executions}</td>
                  <td className="px-3 py-2 font-mono text-[#F4F5F7]">
                    {s.performance.qualifiedSaved}
                  </td>
                  <td className="px-3 py-2 font-mono text-emerald-300">
                    {s.performance.executions > 0 ? `${s.qualificationRate}%` : '—'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => void onToggleStrategy(s.id, !s.performance.enabled)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                        s.performance.enabled
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : 'bg-white/[0.04] text-[#6F7787] border-white/[0.10]'
                      }`}
                    >
                      {s.performance.enabled ? 'ON' : 'OFF'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Split: Execution Audit Journal & Errors + Deployment Architecture Note */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#F4F5F7]">
              Persistent Execution Audit Log
            </h3>
            <span className="text-[11px] font-mono text-[#6F7787]">
              {combinedRuns.length} recent job(s)
            </span>
          </div>

          {combinedRuns.length === 0 ? (
            <p className="text-xs text-[#6F7787] py-6 text-center">
              No automation runs executed yet. All controls remain OFF until you click a Start button.
            </p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {combinedRuns.map((run) => (
                <div
                  key={run.id}
                  className="bg-[#0E1014] border border-white/[0.06] rounded-lg px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono font-semibold text-[#F4F5F7]">
                        {run.moduleKey}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase ${
                          run.status === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : run.status === 'failed'
                            ? 'bg-red-500/15 text-red-300'
                            : 'bg-white/[0.06] text-[#A1A8B6]'
                        }`}
                      >
                        {run.status}
                      </span>
                      {run.executionId && (
                        <span className="text-[10px] font-mono text-[#6F7787]">
                          {run.executionId}
                        </span>
                      )}
                      {run.durationMs ? (
                        <span className="text-[10px] font-mono text-[#6F7787]">
                          {formatDuration(run.durationMs)}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-[#A1A8B6] leading-snug">{run.summary}</p>
                  </div>
                  <span className="text-[11px] font-mono text-[#6F7787] shrink-0 inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatDateTime(run.finishedAt || run.startedAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#F4F5F7]">
              Errors &amp; Worker Architecture
            </h3>
            <span className="text-[11px] font-mono text-[#6F7787]">{failedRuns.length}</span>
          </div>

          {failedRuns.length === 0 ? (
            <div className="py-4 text-center space-y-1.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
              <p className="text-xs text-[#A1A8B6]">No failed automation tasks recorded.</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {failedRuns.map((run) => (
                <div
                  key={run.id}
                  className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-red-200 font-semibold">{run.moduleKey}</span>
                    <span className="text-red-300/70">{formatDateTime(run.finishedAt)}</span>
                  </div>
                  <p className="text-xs text-red-200 leading-snug">
                    {run.errorMessage || run.summary}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-white/[0.06] space-y-2 text-[11px] text-[#A1A8B6] leading-relaxed">
            <div className="flex items-center gap-1.5 text-[#F4F5F7] font-semibold">
              <Cpu className="w-3.5 h-3.5" />
              Background Worker &amp; Cloud Run Note
            </div>
            <p className="text-[#6F7787]">
              {worker?.deploymentNote ||
                'Background server worker ticks every 30s and persists state to disk + Firestore. Configure external free cron hitting POST /api/automation/cron-tick if deploying on scale-to-zero Cloud Run.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
