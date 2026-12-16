import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FilePlus2,
  Pause,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  createScheduledResearchJob,
  deleteResearchJob,
  logRecruitmentActivity,
  queueCeoApprovalRequest,
  submitEditorApplication,
  updateEditorApplicationStage,
  updateEditorCandidateRecord,
  updateResearchJobSchedule,
} from '../../lib/firestoreService';
import {
  fetchResearchQuotaStatus,
  runEditorRecruitmentApi,
  syncScheduledResearchJobsApi,
  type EditorRecruitmentRunResponse,
  type ZeroBudgetResearchStatus,
} from '../../lib/researchApi';
import { ZeroBudgetQuotaPanel } from './ZeroBudgetQuotaPanel';
import type {
  EditorApplicationRecord,
  EditorApplicationStage,
  EditorCandidateRecord,
  EditorCandidateStatus,
  RecruitmentActivityRecord,
  ResearchJobRecord,
  ResearchScheduleCadence,
  SearchProviderId,
  UserProfile,
} from '../../types/os';

import type { AutomationDashboardPayload } from '../../lib/automationApi';
import type { AutomationModuleKey } from '../../types/os';
import { AutomationControlBar } from './AutomationControlBar';

interface EditorRecruitmentViewProps {
  profile: UserProfile;
  jobs: ResearchJobRecord[];
  candidates: EditorCandidateRecord[];
  applications: EditorApplicationRecord[];
  activities: RecruitmentActivityRecord[];
  onJumpToApprovals: () => void;
  automationDashboard: AutomationDashboardPayload | null;
  busyAutomationModule: AutomationModuleKey | 'ALL' | null;
  onStartAutomation: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onStopAutomation: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onOpenAutomationCenter: () => void;
}

const SKILL_SUGGESTIONS = [
  'Premiere Pro',
  'After Effects',
  'DaVinci Resolve',
  'Short-Form Reels / TikTok',
  'Motion Graphics',
  'YouTube Long-Form',
  'Podcast Video Editing',
  'Color Grading',
];

const RECRUITMENT_PRESETS = [
  {
    title: 'Find 10 experienced short-form video editors',
    requiredSkills: 'Short-form video editing, Reels, TikTok, Premiere Pro, CapCut, After Effects',
    budgetRange: '$400 - $1,200/month or per-video',
    experienceLevel: 'Mid to Senior',
    availabilityRequirement: '20-35 hrs/week',
    quantity: 10,
    cadence: 'weekly' as ResearchScheduleCadence,
  },
  {
    title: 'Find 10 motion graphics editors',
    requiredSkills: 'Motion Graphics, After Effects, 2D/3D Typography, Commercial Video Editing',
    budgetRange: '$800 - $2,000/month or per-project',
    experienceLevel: 'Senior',
    availabilityRequirement: '15-30 hrs/week',
    quantity: 10,
    cadence: 'weekly' as ResearchScheduleCadence,
  },
];

const CANDIDATE_STAGES: EditorCandidateStatus[] = [
  'discovered',
  'shortlisted',
  'invited',
  'applied',
  'test_edit',
  'interview',
  'approval_queued',
  'approved_for_hire',
  'rejected',
];

const APPLICATION_STAGES: EditorApplicationStage[] = [
  'submitted',
  'screening',
  'test_edit',
  'interview',
  'recommended',
  'hired',
  'rejected',
];

export function EditorRecruitmentView({
  profile,
  jobs,
  candidates,
  applications,
  activities,
  onJumpToApprovals,
  automationDashboard,
  busyAutomationModule,
  onStartAutomation,
  onStopAutomation,
  onOpenAutomationCenter,
}: EditorRecruitmentViewProps) {
  const recruitJobs = useMemo(
    () => jobs.filter((j) => j.jobType === 'editor_recruitment'),
    [jobs]
  );

  const [section, setSection] = useState<'candidates' | 'applications' | 'scheduled' | 'activity'>(
    'candidates'
  );
  const [quotaStatus, setQuotaStatus] = useState<ZeroBudgetResearchStatus | null>(null);
  const [dueJobIds, setDueJobIds] = useState<string[]>([]);

  // Discovery Runner state (strictly ₹0 conservation defaults)
  const [requiredSkills, setRequiredSkills] = useState(
    'Short-form video editing, Premiere Pro, After Effects, Reels'
  );
  const [budgetRange, setBudgetRange] = useState('$25–$60 per short / $800–$1,500 monthly');
  const [experienceLevel, setExperienceLevel] = useState('Mid to Senior');
  const [availabilityRequirement, setAvailabilityRequirement] = useState('20+ hrs/week');
  const [country, setCountry] = useState('Global / Remote');
  const [quantity, setQuantity] = useState(6);
  const [preferredProvider, setPreferredProvider] = useState<SearchProviderId | 'auto'>('auto');
  const [allowFirecrawlKeylessFallback, setAllowFirecrawlKeylessFallback] = useState(true);

  const [running, setRunning] = useState(false);
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<EditorRecruitmentRunResponse | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [expandedCandidateId, setExpandedCandidateId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Dedicated Editor Application Form state (for direct or CEO-assisted submission)
  const [showAppForm, setShowAppForm] = useState(false);
  const [appFullName, setAppFullName] = useState('');
  const [appEmail, setAppEmail] = useState('');
  const [appPortfolioUrl, setAppPortfolioUrl] = useState('');
  const [appShowreelUrl, setAppShowreelUrl] = useState('');
  const [appSoftwareSkills, setAppSoftwareSkills] = useState('');
  const [appEditingStyles, setAppEditingStyles] = useState('');
  const [appYearsExp, setAppYearsExp] = useState(2);
  const [appAvailHours, setAppAvailHours] = useState(25);
  const [appExpectedRate, setAppExpectedRate] = useState('');
  const [appTimezone, setAppTimezone] = useState('');
  const [appNotes, setAppNotes] = useState('');
  const [submittingApp, setSubmittingApp] = useState(false);

  // Schedule state
  const [schedTitle, setSchedTitle] = useState('');
  const [schedCadence, setSchedCadence] = useState<ResearchScheduleCadence>('weekly');

  const refreshQuotaStatus = () => {
    fetchResearchQuotaStatus()
      .then(setQuotaStatus)
      .catch(() => {});
  };

  useEffect(() => {
    refreshQuotaStatus();
  }, []);

  useEffect(() => {
    if (recruitJobs.length === 0) return;
    syncScheduledResearchJobsApi(recruitJobs)
      .then((res) => setDueJobIds(res.dueJobIds))
      .catch(() => {});
  }, [recruitJobs]);

  const existingPortfolioKeys = useMemo(
    () => candidates.map((c) => c.normalizedPortfolioKey || c.portfolioUrl).filter(Boolean),
    [candidates]
  );
  const existingNames = useMemo(
    () => candidates.map((c) => c.fullName).filter(Boolean),
    [candidates]
  );

  const handleRunRecruitment = async (e?: React.FormEvent, overrideJob?: ResearchJobRecord) => {
    if (e) e.preventDefault();
    setError(null);
    setNotice(null);
    setRunning(true);
    setRunningJobId(overrideJob?.id || null);

    try {
      const res = await runEditorRecruitmentApi({
        requiredSkills: overrideJob?.requiredSkills || requiredSkills,
        budgetRange: overrideJob?.budgetRange || budgetRange,
        experienceLevel: overrideJob?.experienceLevel || experienceLevel,
        availabilityRequirement: overrideJob?.availabilityRequirement || availabilityRequirement,
        country: overrideJob?.targetCountry || country,
        quantity: Math.min(12, Math.max(1, overrideJob?.targetQuantity || quantity)),
        preferredProvider,
        allowFirecrawlKeylessFallback,
        existingJobId: overrideJob?.id,
        jobTitle: overrideJob?.title,
        existingPortfolioKeys,
        existingNames,
      });

      setLastRun(res);
      setNotice(
        res.candidatesFoundCount === 0
          ? res.comparisonReport
          : `Discovered ${res.candidatesFoundCount} real public editor portfolios via ${res.providerUsed}${res.cacheHit ? ' (cached — 0 search credits spent)' : ''} (${res.duplicatesSkippedCount} duplicates skipped).`
      );
      if (res.candidatesFoundCount > 0) {
        setSection('candidates');
      }
      refreshQuotaStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete editor talent discovery.');
      refreshQuotaStatus();
    } finally {
      setRunning(false);
      setRunningJobId(null);
    }
  };

  const handleQueueHiringApproval = async (candidate: EditorCandidateRecord) => {
    setError(null);
    setNotice(null);
    setBusyId(candidate.id);
    try {
      await queueCeoApprovalRequest({
        agentSlug: 'editor_hiring',
        actionType: 'approve_editor_hire',
        title: `Hiring Approval: ${candidate.fullName} (${candidate.sourcePlatform})`,
        summary: `Score: ${candidate.score}/100 · Portfolio: ${candidate.portfolioUrl} · Verified Skills: ${candidate.verifiedSkills} · Contact: ${candidate.publicContact || 'Via Application'}`,
        targetCollection: 'editorCandidates',
        targetId: candidate.id,
        payloadPreview: JSON.stringify(
          {
            fullName: candidate.fullName,
            portfolioUrl: candidate.portfolioUrl,
            sourcePlatform: candidate.sourcePlatform,
            verifiedSkills: candidate.verifiedSkills,
            editingStyles: candidate.editingStyles,
            availability: candidate.availability,
            expectedRate: candidate.expectedRate,
            evaluationCriteria: candidate.evaluationCriteria,
          },
          null,
          2
        ),
        actor: profile,
      });
      await updateEditorCandidateRecord(
        candidate.id,
        { researchStatus: 'approval_queued' },
        profile,
        `Queued ${candidate.fullName} for CEO hiring approval (never auto-hired).`
      );
      setNotice(
        `Recommended "${candidate.fullName}" for CEO approval in AI Agent Approvals.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue hiring approval.');
    } finally {
      setBusyId(null);
    }
  };

  const handleQueueApplicationApproval = async (app: EditorApplicationRecord) => {
    setError(null);
    setNotice(null);
    setBusyId(app.id);
    try {
      await queueCeoApprovalRequest({
        agentSlug: 'editor_hiring',
        actionType: 'approve_editor_hire',
        title: `Approve Editor Applicant: ${app.fullName}`,
        summary: `Skills: ${app.softwareSkills} · Exp: ${app.yearsExperience} yrs · Avail: ${app.availabilityHoursPerWeek} hrs/wk · Expected Rate: ${app.expectedRate}`,
        targetCollection: 'editorApplications',
        targetId: app.id,
        payloadPreview: JSON.stringify(app, null, 2),
        actor: profile,
      });
      await updateEditorApplicationStage(app.id, 'recommended', app.notes, profile);
      setNotice(`Applicant "${app.fullName}" queued in AI Agent Approvals for CEO hiring sign-off.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue applicant approval.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmittingApp(true);
    try {
      const appId = await submitEditorApplication({
        fullName: appFullName,
        email: appEmail,
        portfolioUrl: appPortfolioUrl,
        showreelUrl: appShowreelUrl,
        softwareSkills: appSoftwareSkills,
        editingStyles: appEditingStyles,
        yearsExperience: appYearsExp,
        availabilityHoursPerWeek: appAvailHours,
        expectedRate: appExpectedRate,
        timezone: appTimezone,
        notes: appNotes,
      });
      await logRecruitmentActivity({
        applicationId: appId,
        actor: profile,
        eventType: 'application_received',
        summary: `Recorded editor application for ${appFullName} (${appSoftwareSkills}).`,
        sourceUrl: appPortfolioUrl,
      });
      setAppFullName('');
      setAppEmail('');
      setAppPortfolioUrl('');
      setAppShowreelUrl('');
      setAppSoftwareSkills('');
      setAppEditingStyles('');
      setAppExpectedRate('');
      setAppTimezone('');
      setAppNotes('');
      setShowAppForm(false);
      setSection('applications');
      setNotice(`Editor application saved to recruitment pipeline (${appId}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit editor application.');
    } finally {
      setSubmittingApp(false);
    }
  };

  const handleSaveSchedule = async (preset?: (typeof RECRUITMENT_PRESETS)[number]) => {
    setError(null);
    setNotice(null);
    try {
      const title =
        preset?.title ||
        schedTitle.trim() ||
        `Find ${quantity} editors (${requiredSkills.slice(0, 55)})`;
      await createScheduledResearchJob(
        {
          jobType: 'editor_recruitment',
          title,
          targetCountry: country,
          requiredSkills: preset?.requiredSkills || requiredSkills,
          budgetRange: preset?.budgetRange || budgetRange,
          experienceLevel: preset?.experienceLevel || experienceLevel,
          availabilityRequirement: preset?.availabilityRequirement || availabilityRequirement,
          targetQuantity: preset?.quantity || quantity,
          scheduleCadence: preset?.cadence || schedCadence,
        },
        profile
      );
      setSchedTitle('');
      setNotice(`Saved scheduled editor recruitment job "${title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save scheduled recruitment job.');
    }
  };

  const filteredCandidates = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return candidates.filter((c) => {
      if (statusFilter !== 'ALL' && c.researchStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.verifiedSkills.toLowerCase().includes(q) ||
        c.sourcePlatform.toLowerCase().includes(q) ||
        c.editingStyles.toLowerCase().includes(q)
      );
    });
  }, [candidates, statusFilter, searchTerm]);

  const shortlistedCount = candidates.filter((c) =>
    ['shortlisted', 'invited', 'applied', 'test_edit', 'interview', 'approval_queued'].includes(
      c.researchStatus
    )
  ).length;

  return (
    <div className="space-y-6">
      {/* Prominent AUTOMATE HIRING / STOP AUTOMATION Control Bar */}
      <AutomationControlBar
        moduleKey="hiring"
        automationDashboard={automationDashboard}
        busyModule={busyAutomationModule === 'ALL' ? 'hiring' : busyAutomationModule}
        onStartModule={onStartAutomation}
        onStopModule={onStopAutomation}
        onOpenAutomationCenter={onOpenAutomationCenter}
      />

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
            Editor Recruitment Engine
          </h1>
          <p className="mt-1 text-sm text-[#A1A8B6]">
            Discover real video editors & motion designers from permitted public portfolios (Behance, Dribbble, YouTube/Vimeo showreels) and manage applications through CEO hiring approval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setShowAppForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.13] text-xs font-medium text-[#E5E8EE] rounded-lg cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            {showAppForm ? 'Close Application Form' : 'New Editor Application'}
          </button>

          <div className="flex items-center gap-1 p-1 bg-[#13161B] border border-white/[0.10] rounded-lg">
            {(
              [
                { id: 'candidates', label: `Candidates (${candidates.length})` },
                { id: 'applications', label: `Applications (${applications.length})` },
                { id: 'scheduled', label: `Scheduled (${recruitJobs.length})` },
                { id: 'activity', label: `Audit (${activities.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
      </div>

      {/* Zero-Budget (₹0) Provider, Quota & Cache Panel */}
      <ZeroBudgetQuotaPanel
        status={quotaStatus}
        onStatusChange={setQuotaStatus}
        onRefresh={refreshQuotaStatus}
      />

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4">
          <p className="text-xs text-[#A1A8B6]">Public Portfolios Found</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#F4F5F7] tabular-nums">
            {candidates.length}
          </p>
        </div>
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4">
          <p className="text-xs text-[#A1A8B6]">Active Shortlist / Screening</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#E5E8EE] tabular-nums">
            {shortlistedCount}
          </p>
        </div>
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4">
          <p className="text-xs text-[#A1A8B6]">Direct Applications</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {applications.length}
          </p>
        </div>
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4">
          <p className="text-xs text-[#A1A8B6]">Available ₹0 Search Providers</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#F4F5F7] tabular-nums">
            {(quotaStatus?.providers || []).filter(
              (p) => p.status === 'CONNECTED' || p.status === 'AVAILABLE_FALLBACK'
            ).length}{' '}
            / {quotaStatus?.providers.length || 3}
          </p>
        </div>
      </div>

      {/* Dedicated Editor Application Intake Drawer */}
      {showAppForm && (
        <form
          onSubmit={handleSubmitApp}
          className="bg-[#13161B] border border-white/[0.20] rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
            <div>
              <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
                Dedicated Editor Recruitment Application Form
              </h2>
              <p className="text-xs text-[#A1A8B6]">
                Collects verified software skills, portfolio/showreel links, weekly availability, and expected rates into <code className="font-mono">editorApplications</code>. (Also live on the public Careers page for invited editors.)
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <input
              type="text"
              required
              placeholder="Editor Full Name *"
              value={appFullName}
              onChange={(e) => setAppFullName(e.target.value)}
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
            />
            <input
              type="email"
              required
              placeholder="Email Address *"
              value={appEmail}
              onChange={(e) => setAppEmail(e.target.value)}
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
            />
            <input
              type="url"
              required
              placeholder="Portfolio URL (Behance / Website) *"
              value={appPortfolioUrl}
              onChange={(e) => setAppPortfolioUrl(e.target.value)}
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
            />
            <input
              type="url"
              placeholder="Showreel URL (YouTube / Vimeo)"
              value={appShowreelUrl}
              onChange={(e) => setAppShowreelUrl(e.target.value)}
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
            />
            <input
              type="text"
              required
              placeholder="Software Stack (Premiere, AE, Resolve) *"
              value={appSoftwareSkills}
              onChange={(e) => setAppSoftwareSkills(e.target.value)}
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
            />
            <input
              type="text"
              required
              placeholder="Editing Styles (Reels, Documentary, Motion) *"
              value={appEditingStyles}
              onChange={(e) => setAppEditingStyles(e.target.value)}
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
            />
            <input
              type="number"
              min={0}
              max={40}
              value={appYearsExp}
              onChange={(e) => setAppYearsExp(Number(e.target.value))}
              placeholder="Years Experience"
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm font-mono text-[#F4F5F7] outline-none"
            />
            <input
              type="number"
              min={1}
              max={80}
              value={appAvailHours}
              onChange={(e) => setAppAvailHours(Number(e.target.value))}
              placeholder="Availability (hrs/week)"
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm font-mono text-[#F4F5F7] outline-none"
            />
            <input
              type="text"
              required
              placeholder="Expected Rate (e.g., $40/video or $1,200/mo) *"
              value={appExpectedRate}
              onChange={(e) => setAppExpectedRate(e.target.value)}
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
            />
            <input
              type="text"
              placeholder="Timezone (e.g., IST, EST, GMT)"
              value={appTimezone}
              onChange={(e) => setAppTimezone(e.target.value)}
              className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
            />
            <input
              type="text"
              placeholder="Notes / Test-edit availability"
              value={appNotes}
              onChange={(e) => setAppNotes(e.target.value)}
              className="sm:col-span-2 px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submittingApp}
              className="px-5 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg cursor-pointer"
            >
              {submittingApp ? 'Saving Application...' : 'Save Application to Pipeline'}
            </button>
          </div>
        </form>
      )}

      {/* Talent Discovery Runner */}
      <form
        onSubmit={(e) => handleRunRecruitment(e)}
        className="bg-[#13161B] border border-white/[0.10] rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
              Discover Real Video Editors from Public Portfolios
            </h2>
            <p className="text-xs text-[#A1A8B6]">
              Extracts software skills & styles ONLY when evidenced in public profiles. Never fabricates candidates, portfolios, rates, or availability.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#E5E8EE]">
            <ShieldCheck className="w-3.5 h-3.5" />
            CEO Hiring Approval Mandatory
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SKILL_SUGGESTIONS.map((skill) => (
            <button
              key={skill}
              type="button"
              onClick={() => {
                if (!requiredSkills.toLowerCase().includes(skill.toLowerCase())) {
                  setRequiredSkills((prev) => (prev ? `${prev}, ${skill}` : skill));
                }
              }}
              className="px-2.5 py-1 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.10] rounded text-[11px] text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
            >
              + {skill}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Required Editing Skills *</label>
            <input
              type="text"
              required
              value={requiredSkills}
              onChange={(e) => setRequiredSkills(e.target.value)}
              className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Budget Range</label>
            <input
              type="text"
              value={budgetRange}
              onChange={(e) => setBudgetRange(e.target.value)}
              className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Experience Level</label>
            <select
              value={experienceLevel}
              onChange={(e) => setExperienceLevel(e.target.value)}
              className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            >
              <option>Any Experience</option>
              <option>Junior (1-2 yrs)</option>
              <option>Mid to Senior</option>
              <option>Senior (4+ yrs)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Availability Requirement</label>
            <input
              type="text"
              value={availabilityRequirement}
              onChange={(e) => setAvailabilityRequirement(e.target.value)}
              className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Region / Timezone</label>
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Quantity (1–12 · Quota Safe)</label>
            <input
              type="number"
              min={1}
              max={12}
              value={quantity}
              onChange={(e) => setQuantity(Math.min(12, Math.max(1, Number(e.target.value))))}
              className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm font-mono text-[#F4F5F7] outline-none"
            />
          </div>

          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Zero-Budget Search Provider (₹0)</label>
            <select
              value={preferredProvider}
              onChange={(e) => setPreferredProvider(e.target.value as SearchProviderId | 'auto')}
              className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            >
              <option value="auto">Auto (₹0 Free Chain: Tavily → Gemini → Firecrawl)</option>
              <option value="tavily_free">Tavily Free Tier (1,000/mo · No Card)</option>
              <option value="firecrawl_keyless">Firecrawl Keyless Fallback (₹0 · IP-Capped)</option>
              <option value="gemini_google_search">Gemini Free Tier Google Search Grounding</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-start gap-2 text-[11px] text-[#A1A8B6] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allowFirecrawlKeylessFallback}
              onChange={(e) => setAllowFirecrawlKeylessFallback(e.target.checked)}
              className="mt-0.5 accent-[#F4F5F7]"
            />
            <span>
              Allow optional <strong>Firecrawl Keyless</strong> fallback in Auto mode (no API key or credit card; subject to daily per-IP cap &amp; prototyping terms).
            </span>
          </label>
          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {running && !runningJobId ? 'Searching Public Portfolios (₹0)...' : 'Discover Real Editors'}
          </button>
        </div>
      </form>

      {error && (
        <div className="p-4 bg-[#1B1F27] border border-white/[0.20] rounded-xl flex items-start gap-2.5 text-sm text-[#F4F5F7]">
          <AlertCircle className="w-4 h-4 text-[#E5E8EE] shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-4 bg-[#13161B] border border-emerald-500/40 rounded-xl flex flex-wrap items-center justify-between gap-3 text-sm text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={onJumpToApprovals}
            className="text-xs underline text-[#E5E8EE] hover:text-[#F4F5F7] cursor-pointer"
          >
            Open CEO Approvals Queue
          </button>
        </div>
      )}

      {lastRun && (
        <div className="p-5 bg-[#090A0C] border border-white/[0.13] rounded-xl space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-display text-sm font-semibold text-[#E5E8EE]">
              AI Candidate Comparison Report
            </span>
            <span className="font-mono text-[11px] text-[#7B8494] tabular-nums">
              Provider: {lastRun.providerUsed}
              {lastRun.cacheHit ? ' (24h Cache Hit · 0 search credits)' : ''} · {lastRun.totalTokens} tokens ·{' '}
              {lastRun.durationMs}ms
            </span>
          </div>
          <p className="text-[#F4F5F7] leading-relaxed whitespace-pre-wrap">
            {lastRun.comparisonReport}
          </p>
        </div>
      )}

      {/* TAB 1: DISCOVERED CANDIDATES */}
      {section === 'candidates' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7B8494] absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter candidates by name, verified skills, or platform..."
                className="w-full pl-9 pr-3 py-2 bg-[#13161B] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 bg-[#13161B] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            >
              <option value="ALL">All Pipeline Stages</option>
              {CANDIDATE_STAGES.map((st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          {filteredCandidates.length === 0 ? (
            <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-10 text-center space-y-2">
              <Users className="w-8 h-8 text-[#7B8494] mx-auto" />
              <p className="text-sm font-semibold text-[#F4F5F7]">No discovered editor candidates yet</p>
              <p className="text-xs text-[#A1A8B6] max-w-md mx-auto">
                Enter your required editing skills above to search permitted public portfolios and showreels with evidence-based evaluation.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredCandidates.map((c) => {
                const expanded = expandedCandidateId === c.id;
                return (
                  <div
                    key={c.id}
                    className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-4"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="font-display text-base font-bold text-[#F4F5F7]">
                            {c.fullName}
                          </h3>
                          <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#090A0C] border border-white/[0.13] text-[#E5E8EE] tabular-nums">
                            Score {c.score}/100
                          </span>
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#090A0C] text-[#A1A8B6]">
                            {c.sourcePlatform}
                          </span>
                          <span className="font-mono text-[10px] uppercase text-[#7B8494]">
                            Confidence: {c.confidenceLevel}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#A1A8B6]">
                          <a
                            href={c.portfolioUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#E5E8EE] hover:underline break-all"
                          >
                            View Public Portfolio / Showreel
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                          <span>
                            Contact:{' '}
                            <strong className="text-[#F4F5F7]">
                              {c.publicContact || 'Unavailable (invite via portfolio platform)'}
                            </strong>{' '}
                            ({c.contactVerificationStatus})
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          value={c.researchStatus}
                          onChange={(e) =>
                            updateEditorCandidateRecord(
                              c.id,
                              { researchStatus: e.target.value as EditorCandidateStatus },
                              profile,
                              `Moved ${c.fullName} to stage "${e.target.value}".`
                            )
                          }
                          className="px-2.5 py-1.5 bg-[#090A0C] border border-white/[0.13] rounded-lg text-xs text-[#F4F5F7] outline-none"
                        >
                          {CANDIDATE_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st.replace(/_/g, ' ')}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={busyId === c.id || c.researchStatus === 'approval_queued'}
                          onClick={() => handleQueueHiringApproval(c)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          {c.researchStatus === 'approval_queued'
                            ? 'Hiring Approval Queued'
                            : 'Recommend for CEO Approval'}
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedCandidateId(expanded ? null : c.id)}
                          className="px-3 py-1.5 bg-[#090A0C] border border-white/[0.10] text-xs text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg cursor-pointer"
                        >
                          {expanded ? 'Hide Invite & Notes' : 'Invite Draft & Details'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div className="p-3 bg-[#090A0C] border border-white/[0.07] rounded-lg space-y-1">
                        <p className="font-mono text-[10px] uppercase text-emerald-400">
                          Evidence-Backed Skills & Styles
                        </p>
                        <p className="text-[#F4F5F7]">
                          <strong className="text-[#A1A8B6]">Skills:</strong> {c.verifiedSkills}
                        </p>
                        <p className="text-[#F4F5F7]">
                          <strong className="text-[#A1A8B6]">Styles:</strong> {c.editingStyles}
                        </p>
                        <p className="text-[11px] text-[#7B8494] pt-1">{c.evidenceSummary}</p>
                      </div>

                      <div className="p-3 bg-[#090A0C] border border-white/[0.07] rounded-lg space-y-1">
                        <p className="font-mono text-[10px] uppercase text-[#E5E8EE]">
                          AI Evaluation & Comparison
                        </p>
                        <p className="text-[#F4F5F7] leading-relaxed">{c.aiAssessment}</p>
                        <p className="text-[11px] font-mono text-[#A1A8B6] pt-1">
                          {c.evaluationCriteria}
                        </p>
                      </div>

                      <div className="p-3 bg-[#090A0C] border border-white/[0.07] rounded-lg space-y-1">
                        <p className="font-mono text-[10px] uppercase text-amber-300">
                          Experience, Availability & Rate
                        </p>
                        <p className="text-[#F4F5F7]">Experience: {c.experienceLevel}</p>
                        <p className="text-[#A1A8B6]">Availability: {c.availability}</p>
                        <p className="text-[#A1A8B6]">Expected Rate: {c.expectedRate}</p>
                      </div>
                    </div>

                    {expanded && (
                      <div className="pt-3 border-t border-white/[0.08] grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                        <div className="p-4 bg-[#0E1014] border border-white/[0.08] rounded-lg space-y-2">
                          <p className="font-semibold text-[#E5E8EE]">
                            Personalized Recruitment Invitation Draft (CEO Review)
                          </p>
                          <p className="text-[#A1A8B6] whitespace-pre-wrap leading-relaxed">
                            {c.recruitmentInviteDraft}
                          </p>
                        </div>
                        <div className="p-4 bg-[#0E1014] border border-white/[0.08] rounded-lg space-y-2">
                          <p className="font-semibold text-[#E5E8EE]">Comparison & Screening Notes</p>
                          <p className="text-[#F4F5F7] leading-relaxed">{c.comparisonNotes}</p>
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

      {/* TAB 2: EDITOR APPLICATIONS PIPELINE */}
      {section === 'applications' && (
        <div className="space-y-4">
          {applications.length === 0 ? (
            <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-10 text-center space-y-2">
              <ClipboardList className="w-8 h-8 text-[#7B8494] mx-auto" />
              <p className="text-sm font-semibold text-[#F4F5F7]">No editor applications yet</p>
              <p className="text-xs text-[#A1A8B6]">
                Applications submitted on the public Careers page or via the form above appear here for screening, test edits, interviews, and CEO hiring approval.
              </p>
            </div>
          ) : (
            applications.map((app) => (
              <div
                key={app.id}
                className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base font-bold text-[#F4F5F7]">
                        {app.fullName}
                      </h3>
                      <span className="font-mono text-xs text-[#E5E8EE]">{app.email}</span>
                      <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-[#090A0C] border border-white/[0.10] text-[#A1A8B6]">
                        Stage: {app.stage.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-[#A1A8B6] mt-1">
                      Skills: {app.softwareSkills} · Styles: {app.editingStyles}
                    </p>
                    <p className="text-xs text-[#7B8494] font-mono mt-0.5">
                      {app.yearsExperience} yrs exp · {app.availabilityHoursPerWeek} hrs/wk · Rate:{' '}
                      {app.expectedRate} {app.timezone ? `· ${app.timezone}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <a
                      href={app.portfolioUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#090A0C] border border-white/[0.10] text-xs text-[#E5E8EE] rounded-lg"
                    >
                      Portfolio <ExternalLink className="w-3 h-3" />
                    </a>
                    {app.showreelUrl && (
                      <a
                        href={app.showreelUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#090A0C] border border-white/[0.10] text-xs text-[#E5E8EE] rounded-lg"
                      >
                        Showreel <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <select
                      value={app.stage}
                      onChange={(e) =>
                        updateEditorApplicationStage(
                          app.id,
                          e.target.value as EditorApplicationStage,
                          app.notes,
                          profile
                        )
                      }
                      className="px-2.5 py-1.5 bg-[#090A0C] border border-white/[0.13] rounded-lg text-xs text-[#F4F5F7] outline-none"
                    >
                      {APPLICATION_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busyId === app.id || app.stage === 'recommended' || app.stage === 'hired'}
                      onClick={() => handleQueueApplicationApproval(app)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Queue CEO Hiring Approval
                    </button>
                  </div>
                </div>
                {app.notes && (
                  <p className="text-xs text-[#A1A8B6] bg-[#090A0C] p-3 rounded-lg border border-white/[0.06]">
                    {app.notes}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: SCHEDULED RECRUITMENT JOBS */}
      {section === 'scheduled' && (
        <div className="space-y-5">
          <div className="bg-[#13161B] border border-white/[0.10] rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
              Configure Scheduled Editor Recruitment Jobs
            </h2>
            <div className="flex flex-wrap gap-2">
              {RECRUITMENT_PRESETS.map((preset) => (
                <button
                  key={preset.title}
                  type="button"
                  onClick={() => handleSaveSchedule(preset)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.13] rounded-lg text-xs text-[#E5E8EE] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Preset: {preset.title}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={schedTitle}
                onChange={(e) => setSchedTitle(e.target.value)}
                placeholder="Custom recruitment schedule title"
                className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
              />
              <select
                value={schedCadence}
                onChange={(e) => setSchedCadence(e.target.value as ResearchScheduleCadence)}
                className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
              >
                <option value="weekly">Weekly Cadence</option>
                <option value="daily">Daily Cadence</option>
                <option value="manual">Manual Only</option>
              </select>
              <button
                type="button"
                onClick={() => handleSaveSchedule()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg cursor-pointer"
              >
                <CalendarClock className="w-4 h-4" />
                Save Recruitment Schedule
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {recruitJobs.map((job) => (
              <div
                key={job.id}
                className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-[#F4F5F7]">{job.title}</span>
                    <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-[#090A0C] border border-white/[0.10] text-[#E5E8EE]">
                      {job.scheduleCadence} · {job.status}
                    </span>
                    {dueJobIds.includes(job.id) && (
                      <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-amber-950/60 border border-amber-400/40 text-amber-300">
                        DUE NOW
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#A1A8B6]">
                    Skills: {job.requiredSkills} · Target: {job.targetQuantity} · Found:{' '}
                    {job.resultsFoundCount} · Duplicates Skipped: {job.duplicatesSkippedCount}
                  </p>
                  <p className="text-[11px] text-[#7B8494]">{job.lastSummary}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => handleRunRecruitment(undefined, job)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {running && runningJobId === job.id ? 'Running...' : 'Run Now'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateResearchJobSchedule(job.id, {
                        status: job.status === 'paused' ? 'active' : 'paused',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#090A0C] border border-white/[0.10] text-xs text-[#F4F5F7] rounded-lg cursor-pointer"
                  >
                    {job.status === 'paused' ? (
                      <>
                        <Play className="w-3.5 h-3.5" /> Resume
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5" /> Pause
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteResearchJob(job.id)}
                    className="p-1.5 bg-[#090A0C] border border-white/[0.10] text-[#A1A8B6] hover:text-red-300 rounded-lg cursor-pointer"
                    title="Delete recruitment job"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: RECRUITMENT AUDIT LOG */}
      {section === 'activity' && (
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
          {activities.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#A1A8B6]">
              No recruitment activity logged yet.
            </p>
          ) : (
            activities.map((act) => (
              <div key={act.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <span className="font-mono text-[10px] uppercase text-[#E5E8EE]">
                    {act.eventType.replace(/_/g, ' ')}
                  </span>
                  <p className="text-[#F4F5F7]">{act.summary}</p>
                  {act.sourceUrl && (
                    <a
                      href={act.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-[#A1A8B6] hover:underline break-all"
                    >
                      {act.sourceUrl}
                    </a>
                  )}
                </div>
                <span className="font-mono text-[11px] text-[#7B8494] shrink-0">
                  {act.actorName} ({act.actorRole})
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
