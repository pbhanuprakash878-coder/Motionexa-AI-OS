import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Globe,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  createScheduledResearchJob,
  deleteResearchJob,
  promoteProspectToLeadsCrm,
  queueCeoApprovalRequest,
  updateProspectResearchRecord,
  updateResearchJobSchedule,
} from '../../lib/firestoreService';
import {
  fetchResearchQuotaStatus,
  runClientDiscoveryApi,
  syncScheduledResearchJobsApi,
  type ClientDiscoveryRunResponse,
  type ZeroBudgetResearchStatus,
} from '../../lib/researchApi';
import { ZeroBudgetQuotaPanel } from './ZeroBudgetQuotaPanel';
import type {
  LeadRecord,
  ProspectResearchRecord,
  ResearchJobRecord,
  ResearchScheduleCadence,
  ResearchSourceRecord,
  SearchProviderId,
  UserProfile,
} from '../../types/os';

import type { AutomationDashboardPayload } from '../../lib/automationApi';
import type { AutomationModuleKey } from '../../types/os';
import { AutomationControlBar } from './AutomationControlBar';

interface ClientDiscoveryViewProps {
  profile: UserProfile;
  leads: LeadRecord[];
  jobs: ResearchJobRecord[];
  sources: ResearchSourceRecord[];
  prospects: ProspectResearchRecord[];
  onJumpToLeads: () => void;
  onJumpToApprovals: () => void;
  automationDashboard: AutomationDashboardPayload | null;
  busyAutomationModule: AutomationModuleKey | 'ALL' | null;
  onStartAutomation: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onStopAutomation: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onOpenAutomationCenter: () => void;
}

const TARGET_INDUSTRIES = [
  'YouTubers & Podcasters',
  'Coaches & Consultants',
  'Real Estate Companies',
  'Fitness Businesses',
  'E-commerce Brands',
  'Marketing Agencies',
  'Personal Brands',
  'Businesses with Active Social Content',
] as const;

const PRESET_JOBS = [
  {
    title: 'Find 10 potential video editing clients in India',
    industry: 'Businesses with Active Social Content',
    country: 'India',
    quantity: 10,
    cadence: 'weekly' as ResearchScheduleCadence,
  },
  {
    title: 'Find 8 podcast creators in the US',
    industry: 'YouTubers & Podcasters',
    country: 'United States',
    quantity: 8,
    cadence: 'weekly' as ResearchScheduleCadence,
  },
];

function contactStatusStyle(status: ProspectResearchRecord['contactVerificationStatus']): string {
  if (status === 'verified_public') return 'text-emerald-400 border-emerald-500/35 bg-emerald-950/30';
  if (status === 'unverified') return 'text-amber-300 border-amber-500/35 bg-amber-950/30';
  return 'text-[#7B8494] border-white/[0.10] bg-[#090A0C]';
}

function contactStatusLabel(status: ProspectResearchRecord['contactVerificationStatus']): string {
  if (status === 'verified_public') return 'VERIFIED PUBLIC CONTACT';
  if (status === 'unverified') return 'UNVERIFIED SNIPPET CONTACT';
  return 'CONTACT UNAVAILABLE';
}

export function ClientDiscoveryView({
  profile,
  leads,
  jobs,
  sources,
  prospects,
  onJumpToLeads,
  onJumpToApprovals,
  automationDashboard,
  busyAutomationModule,
  onStartAutomation,
  onStopAutomation,
  onOpenAutomationCenter,
}: ClientDiscoveryViewProps) {
  const clientJobs = useMemo(
    () => jobs.filter((j) => j.jobType === 'client_discovery'),
    [jobs]
  );
  const clientSources = useMemo(
    () => sources.filter((s) => s.jobType === 'client_discovery'),
    [sources]
  );

  const [section, setSection] = useState<'prospects' | 'scheduled' | 'sources'>('prospects');
  const [quotaStatus, setQuotaStatus] = useState<ZeroBudgetResearchStatus | null>(null);
  const [dueJobIds, setDueJobIds] = useState<string[]>([]);

  // Runner form state (strictly ₹0 conservation defaults)
  const [industry, setIndustry] = useState<string>(TARGET_INDUSTRIES[0]);
  const [country, setCountry] = useState('United States');
  const [quantity, setQuantity] = useState(6);
  const [nicheNotes, setNicheNotes] = useState('');
  const [preferredProvider, setPreferredProvider] = useState<SearchProviderId | 'auto'>('auto');
  const [allowFirecrawlKeylessFallback, setAllowFirecrawlKeylessFallback] = useState(true);
  const [running, setRunning] = useState(false);
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<ClientDiscoveryRunResponse | null>(null);

  // Filters
  const [filterIndustry, setFilterIndustry] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyProspectId, setBusyProspectId] = useState<string | null>(null);

  // Scheduled job creation form
  const [schedTitle, setSchedTitle] = useState('');
  const [schedCadence, setSchedCadence] = useState<ResearchScheduleCadence>('weekly');
  const [savingSchedule, setSavingSchedule] = useState(false);

  const refreshQuotaStatus = () => {
    fetchResearchQuotaStatus()
      .then(setQuotaStatus)
      .catch(() => {});
  };

  useEffect(() => {
    refreshQuotaStatus();
  }, []);

  useEffect(() => {
    if (clientJobs.length === 0) return;
    syncScheduledResearchJobsApi(clientJobs)
      .then((res) => setDueJobIds(res.dueJobIds))
      .catch(() => {});
  }, [clientJobs]);

  const existingDomains = useMemo(() => {
    const set = new Set<string>();
    leads.forEach((l) => {
      if (l.website) set.add(l.website);
    });
    prospects.forEach((p) => {
      if (p.website) {
        set.add(p.website);
      } else if (p.normalizedDomain) {
        set.add(p.normalizedDomain);
      }
    });
    return Array.from(set);
  }, [leads, prospects]);

  const existingBrandNames = useMemo(() => {
    const set = new Set<string>();
    leads.forEach((l) => {
      if (l.brandName) set.add(l.brandName);
    });
    prospects.forEach((p) => {
      if (p.businessName) set.add(p.businessName);
    });
    return Array.from(set);
  }, [leads, prospects]);

  const handleRunDiscovery = async (e?: React.FormEvent, overrideJob?: ResearchJobRecord) => {
    if (e) e.preventDefault();
    setError(null);
    setNotice(null);
    setRunning(true);
    setRunningJobId(overrideJob?.id || null);

    try {
      const targetIndustry = overrideJob?.targetIndustry || industry;
      const targetCountry = overrideJob?.targetCountry || country;
      const targetQty = overrideJob?.targetQuantity || quantity;

      const res = await runClientDiscoveryApi({
        industry: targetIndustry,
        country: targetCountry,
        quantity: Math.min(12, Math.max(1, targetQty)),
        nicheNotes: overrideJob ? '' : nicheNotes,
        preferredProvider,
        allowFirecrawlKeylessFallback,
        existingJobId: overrideJob?.id,
        jobTitle: overrideJob?.title,
        existingDomains,
        existingBrandNames,
      });

      setLastRun(res);
      setNotice(
        res.prospectsFoundCount === 0
          ? res.executiveSummary
          : `Discovered ${res.prospectsFoundCount} verified public prospects via ${res.providerUsed}${res.cacheHit ? ' (cached — 0 search credits spent)' : ''} (${res.sourcesCollectedCount} sources verified, ${res.duplicatesSkippedCount} duplicates skipped).`
      );
      if (res.prospectsFoundCount > 0) {
        setSection('prospects');
      }
      refreshQuotaStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete live internet research.');
      refreshQuotaStatus();
    } finally {
      setRunning(false);
      setRunningJobId(null);
    }
  };

  const handleCreateSchedule = async (preset?: (typeof PRESET_JOBS)[number]) => {
    setError(null);
    setNotice(null);
    setSavingSchedule(true);
    try {
      const title =
        preset?.title ||
        schedTitle.trim() ||
        `Find ${quantity} ${industry} clients in ${country}`;
      await createScheduledResearchJob(
        {
          jobType: 'client_discovery',
          title,
          targetIndustry: preset?.industry || industry,
          targetCountry: preset?.country || country,
          targetQuantity: preset?.quantity || quantity,
          scheduleCadence: preset?.cadence || schedCadence,
        },
        profile
      );
      setSchedTitle('');
      setNotice(`Scheduled research job "${title}" saved. Outreach will still require CEO approval.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save scheduled job.');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handlePromoteToLead = async (prospect: ProspectResearchRecord) => {
    setError(null);
    setNotice(null);
    setBusyProspectId(prospect.id);
    try {
      await promoteProspectToLeadsCrm(prospect, profile);
      setNotice(`Saved "${prospect.businessName}" to Leads CRM with source URL and draft outreach.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to promote prospect to Leads CRM.');
    } finally {
      setBusyProspectId(null);
    }
  };

  const handleQueueOutreachApproval = async (prospect: ProspectResearchRecord) => {
    setError(null);
    setNotice(null);
    setBusyProspectId(prospect.id);
    try {
      let leadId = prospect.promotedLeadId;
      if (!leadId) {
        leadId = await promoteProspectToLeadsCrm(prospect, profile);
      }
      await queueCeoApprovalRequest({
        agentSlug: 'sales',
        actionType: prospect.publicContactEmail ? 'send_email_outreach' : 'send_instagram_dm',
        title: `Outreach Authorization: ${prospect.businessName}`,
        summary: `Source: ${prospect.sourceUrl} · Contact: ${prospect.publicContactEmail || 'Public IG / Manual'} (${prospect.contactVerificationStatus}) · Score: ${prospect.score}/100`,
        targetCollection: 'leads',
        targetId: leadId,
        payloadPreview: JSON.stringify(
          {
            businessName: prospect.businessName,
            sourceUrl: prospect.sourceUrl,
            publicContactEmail: prospect.publicContactEmail,
            contactVerificationStatus: prospect.contactVerificationStatus,
            draftEmailSubject: prospect.draftEmailSubject,
            draftEmailBody: prospect.draftEmailBody,
            draftInstagramDm: prospect.draftInstagramDm,
          },
          null,
          2
        ),
        actor: profile,
      });
      await updateProspectResearchRecord(prospect.id, { researchStatus: 'approval_queued' });
      setNotice(
        `Queued "${prospect.businessName}" in AI Agent Approvals for explicit CEO sign-off before any message is sent.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue CEO approval.');
    } finally {
      setBusyProspectId(null);
    }
  };

  const filteredProspects = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return prospects.filter((p) => {
      if (filterIndustry !== 'ALL' && p.industry !== filterIndustry) return false;
      if (filterStatus !== 'ALL' && p.researchStatus !== filterStatus) return false;
      if (!q) return true;
      return (
        p.businessName.toLowerCase().includes(q) ||
        p.normalizedDomain.toLowerCase().includes(q) ||
        p.country.toLowerCase().includes(q) ||
        p.industry.toLowerCase().includes(q)
      );
    });
  }, [prospects, filterIndustry, filterStatus, searchTerm]);

  const verifiedContactCount = prospects.filter(
    (p) => p.contactVerificationStatus === 'verified_public'
  ).length;
  const promotedCount = prospects.filter((p) => Boolean(p.promotedLeadId)).length;

  return (
    <div className="space-y-6">
      {/* Manual Automation Control Bar — AUTOMATE LEADS / STOP AUTOMATION */}
      <AutomationControlBar
        moduleKey="leads"
        automationDashboard={automationDashboard}
        busyModule={busyAutomationModule === 'ALL' ? 'leads' : busyAutomationModule}
        onStartModule={onStartAutomation}
        onStopModule={onStopAutomation}
        onOpenAutomationCenter={onOpenAutomationCenter}
      />

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
            Client Discovery Engine
          </h1>
          <p className="mt-1 text-sm text-[#A1A8B6]">
            AI Client Acquisition Agent searching real, publicly accessible internet sources with source URLs, contact verification, and CEO outreach approval gates.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#13161B] border border-white/[0.10] rounded-lg self-start">
          {(
            [
              { id: 'prospects', label: `Prospects (${prospects.length})` },
              {
                id: 'scheduled',
                label: `Scheduled Jobs (${clientJobs.length})`,
              },
              { id: 'sources', label: `Verified Sources (${clientSources.length})` },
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

      {/* Zero-Budget (₹0) Provider, Quota & Cache Panel */}
      <ZeroBudgetQuotaPanel
        status={quotaStatus}
        onStatusChange={setQuotaStatus}
        onRefresh={refreshQuotaStatus}
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4">
          <p className="text-xs text-[#A1A8B6]">Discovered Prospects</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#F4F5F7] tabular-nums">
            {prospects.length}
          </p>
        </div>
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4">
          <p className="text-xs text-[#A1A8B6]">Verified Public Contacts</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {verifiedContactCount}
          </p>
        </div>
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4">
          <p className="text-xs text-[#A1A8B6]">Promoted to Leads CRM</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#E5E8EE] tabular-nums">
            {promotedCount}
          </p>
        </div>
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4">
          <p className="text-xs text-[#A1A8B6]">Public Source URLs Logged</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#F4F5F7] tabular-nums">
            {clientSources.length}
          </p>
        </div>
      </div>

      {/* Run Live Prospect Discovery Form */}
      <form
        onSubmit={(e) => handleRunDiscovery(e)}
        className="bg-[#13161B] border border-white/[0.10] rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
              Run Real-Internet Prospect Research
            </h2>
            <p className="text-xs text-[#A1A8B6]">
              Zero fabricated businesses or emails. Every prospect is anchored to a verified public source URL and checked against your existing CRM for duplicates.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#E5E8EE]">
            <ShieldCheck className="w-3.5 h-3.5" />
            CEO Approval Required Before Outreach
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Target Industry</label>
            <select
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            >
              {TARGET_INDUSTRIES.map((ind) => (
                <option key={ind} value={ind}>
                  {ind}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#A1A8B6] mb-1.5">Country / Region</label>
            <input
              type="text"
              required
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="e.g., India, United States, UK"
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

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={nicheNotes}
            onChange={(e) => setNicheNotes(e.target.value)}
            placeholder="Optional focus (e.g., tech podcasts with 50k+ subscribers, luxury real estate teams, D2C skincare)"
            className="flex-1 px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
          />
          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {running && !runningJobId ? 'Searching Public Web (₹0)...' : 'Run Client Discovery'}
          </button>
        </div>

        <label className="flex items-start gap-2 text-[11px] text-[#A1A8B6] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={allowFirecrawlKeylessFallback}
            onChange={(e) => setAllowFirecrawlKeylessFallback(e.target.checked)}
            className="mt-0.5 accent-[#F4F5F7]"
          />
          <span>
            Allow optional <strong>Firecrawl Keyless</strong> fallback in Auto mode when Tavily/Gemini search quotas are unavailable (no API key or credit card; subject to Firecrawl daily per-IP limits and non-commercial/prototyping terms).
          </span>
        </label>
      </form>

      {/* Alerts & Last Run Banner */}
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
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={onJumpToLeads}
              className="underline text-[#E5E8EE] hover:text-[#F4F5F7] cursor-pointer"
            >
              Open Leads CRM
            </button>
            <button
              type="button"
              onClick={onJumpToApprovals}
              className="underline text-[#E5E8EE] hover:text-[#F4F5F7] cursor-pointer"
            >
              Review CEO Approvals
            </button>
          </div>
        </div>
      )}

      {lastRun && (
        <div className="p-4 bg-[#090A0C] border border-white/[0.10] rounded-xl space-y-2 text-xs text-[#A1A8B6]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#F4F5F7]">Latest Research Run Summary</span>
            <span className="font-mono text-[#7B8494] tabular-nums">
              Provider: {lastRun.providerUsed}
              {lastRun.cacheHit ? ' (24h Cache Hit · 0 search credits)' : ''} · Model: {lastRun.modelUsed} ·{' '}
              {lastRun.totalTokens} tokens · {lastRun.durationMs}ms
            </span>
          </div>
          <p className="text-[#F4F5F7] leading-relaxed">{lastRun.executiveSummary}</p>
          <p className="font-mono text-[11px] text-[#7B8494]">
            Queries: {lastRun.queriesExecuted.join(' | ')}
          </p>
        </div>
      )}

      {/* TAB 1: DISCOVERED PROSPECTS */}
      {section === 'prospects' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7B8494] absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter by business name, domain, or country..."
                className="w-full pl-9 pr-3 py-2 bg-[#13161B] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
              />
            </div>
            <select
              value={filterIndustry}
              onChange={(e) => setFilterIndustry(e.target.value)}
              className="px-3 py-2 bg-[#13161B] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            >
              <option value="ALL">All Industries</option>
              {TARGET_INDUSTRIES.map((ind) => (
                <option key={ind} value={ind}>
                  {ind}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-2 bg-[#13161B] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value="new">New</option>
              <option value="reviewed">Reviewed</option>
              <option value="promoted_to_crm">Saved to Leads CRM</option>
              <option value="approval_queued">Approval Queued</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          {filteredProspects.length === 0 ? (
            <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-10 text-center space-y-2">
              <Globe className="w-8 h-8 text-[#7B8494] mx-auto" />
              <p className="text-sm font-semibold text-[#F4F5F7]">No client prospects found yet</p>
              <p className="text-xs text-[#A1A8B6] max-w-md mx-auto">
                Choose a target industry and country above to run real public internet discovery. Every record includes verifiable source URLs and contact status.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredProspects.map((p) => {
                const isExpanded = expandedId === p.id;
                const isBusy = busyProspectId === p.id;
                return (
                  <div
                    key={p.id}
                    className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-4"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="font-display text-base font-bold text-[#F4F5F7]">
                            {p.businessName}
                          </h3>
                          <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#090A0C] border border-white/[0.13] text-[#E5E8EE] tabular-nums">
                            Score {p.score}/100
                          </span>
                          <span className="text-[11px] font-mono uppercase text-[#A1A8B6]">
                            Confidence: {p.confidenceLevel}
                          </span>
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded border ${contactStatusStyle(
                              p.contactVerificationStatus
                            )}`}
                          >
                            {contactStatusLabel(p.contactVerificationStatus)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#A1A8B6]">
                          <span>
                            {p.industry} · {p.country}
                          </span>
                          <a
                            href={p.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#E5E8EE] hover:underline break-all"
                          >
                            {p.normalizedDomain || p.sourceUrl}
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                          {p.publicContactEmail && (
                            <span className="font-mono text-emerald-300">{p.publicContactEmail}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {p.promotedLeadId ? (
                          <button
                            type="button"
                            onClick={onJumpToLeads}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#090A0C] border border-emerald-500/40 text-emerald-300 text-xs font-medium rounded-lg cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            In Leads CRM
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handlePromoteToLead(p)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.13] text-[#F4F5F7] text-xs font-medium rounded-lg cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            Save to Leads CRM
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy || p.researchStatus === 'approval_queued'}
                          onClick={() => handleQueueOutreachApproval(p)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {p.researchStatus === 'approval_queued'
                            ? 'Approval Queued'
                            : 'Queue CEO Outreach Approval'}
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : p.id)}
                          className="px-3 py-1.5 bg-[#090A0C] border border-white/[0.10] text-xs text-[#A1A8B6] hover:text-[#F4F5F7] rounded-lg cursor-pointer"
                        >
                          {isExpanded ? 'Hide Drafts' : 'View Evidence & Drafts'}
                        </button>
                      </div>
                    </div>

                    {/* Transparent Separation: Verified Facts vs AI Estimate vs Missing Info */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div className="p-3 bg-[#090A0C] border border-white/[0.07] rounded-lg space-y-1">
                        <p className="font-mono text-[10px] uppercase text-emerald-400">
                          Verified Public Evidence
                        </p>
                        <p className="text-[#F4F5F7] leading-relaxed">{p.evidenceSummary}</p>
                        {p.publicSocialLinks && (
                          <p className="text-[11px] text-[#7B8494] break-all pt-1">
                            Socials: {p.publicSocialLinks}
                          </p>
                        )}
                      </div>

                      <div className="p-3 bg-[#090A0C] border border-white/[0.07] rounded-lg space-y-1">
                        <p className="font-mono text-[10px] uppercase text-[#E5E8EE]">
                          AI Assessment & Score Breakdown
                        </p>
                        <p className="text-[#F4F5F7] leading-relaxed">{p.aiAssessment}</p>
                        <p className="text-[11px] font-mono text-[#A1A8B6] pt-1">
                          {p.scoreCriteriaBreakdown}
                        </p>
                      </div>

                      <div className="p-3 bg-[#090A0C] border border-white/[0.07] rounded-lg space-y-1">
                        <p className="font-mono text-[10px] uppercase text-amber-300">
                          Unavailable / Missing Information
                        </p>
                        <p className="text-[#A1A8B6] leading-relaxed">{p.missingInformation}</p>
                        <p className="text-[11px] text-[#7B8494] pt-1">
                          Researched: {p.researchedAt ? new Date(p.researchedAt).toLocaleString() : 'Recorded'}
                        </p>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pt-3 border-t border-white/[0.08] grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                        <div className="p-4 bg-[#0E1014] border border-white/[0.08] rounded-lg space-y-2">
                          <p className="font-semibold text-[#E5E8EE]">
                            Personalized Email Draft (For CEO Approval Only)
                          </p>
                          <p className="text-[#F4F5F7] font-medium">
                            Subject: {p.draftEmailSubject || 'N/A'}
                          </p>
                          <p className="text-[#A1A8B6] whitespace-pre-wrap leading-relaxed">
                            {p.draftEmailBody || 'No email draft prepared.'}
                          </p>
                        </div>
                        <div className="p-4 bg-[#0E1014] border border-white/[0.08] rounded-lg space-y-2">
                          <p className="font-semibold text-[#E5E8EE]">
                            Instagram DM Draft & Content Opportunities
                          </p>
                          <p className="text-[#A1A8B6] whitespace-pre-wrap leading-relaxed">
                            {p.draftInstagramDm || 'No DM draft prepared.'}
                          </p>
                          <div className="pt-2 border-t border-white/[0.06]">
                            <p className="text-[11px] font-mono text-[#7B8494] uppercase">
                              Editing Opportunities
                            </p>
                            <p className="text-[#F4F5F7] mt-1">{p.contentOpportunities}</p>
                          </div>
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

      {/* TAB 2: AUTONOMOUS SCHEDULED RESEARCH JOBS */}
      {section === 'scheduled' && (
        <div className="space-y-5">
          <div className="bg-[#13161B] border border-white/[0.10] rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
                  Configure Autonomous Client Discovery Schedule
                </h2>
                <p className="text-xs text-[#A1A8B6]">
                  Save recurring discovery briefs (daily or weekly). Scheduled runs collect prospects and draft outreach but never auto-send messages without CEO approval.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {PRESET_JOBS.map((preset) => (
                <button
                  key={preset.title}
                  type="button"
                  disabled={savingSchedule}
                  onClick={() => handleCreateSchedule(preset)}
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
                placeholder={`Job title (default: Find ${quantity} ${industry} in ${country})`}
                className="sm:col-span-1 px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
              />
              <select
                value={schedCadence}
                onChange={(e) => setSchedCadence(e.target.value as ResearchScheduleCadence)}
                className="px-3 py-2 bg-[#090A0C] border border-white/[0.10] rounded-lg text-sm text-[#F4F5F7] outline-none"
              >
                <option value="daily">Daily Cadence</option>
                <option value="weekly">Weekly Cadence</option>
                <option value="manual">Manual Trigger Only</option>
              </select>
              <button
                type="button"
                disabled={savingSchedule}
                onClick={() => handleCreateSchedule()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg cursor-pointer"
              >
                <CalendarClock className="w-4 h-4" />
                Save Scheduled Job
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {clientJobs.length === 0 ? (
              <p className="text-sm text-[#A1A8B6] bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
                No client discovery jobs recorded yet. Run a discovery search or add a preset schedule above.
              </p>
            ) : (
              clientJobs.map((job) => {
                const isDue = dueJobIds.includes(job.id);
                return (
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
                        {isDue && (
                          <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-amber-950/60 border border-amber-400/40 text-amber-300">
                            DUE NOW
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#A1A8B6]">
                        {job.targetIndustry} · {job.targetCountry} · Target: {job.targetQuantity} · Found:{' '}
                        {job.resultsFoundCount} · Duplicates Skipped: {job.duplicatesSkippedCount}
                      </p>
                      <p className="text-[11px] text-[#7B8494]">{job.lastSummary}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={running}
                        onClick={() => handleRunDiscovery(undefined, job)}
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
                        title="Delete research job"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: RAW VERIFIED PUBLIC SOURCES AUDIT */}
      {section === 'sources' && (
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0E1014] text-[#7B8494] font-mono uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-3">Source URL & Title</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Query Used</th>
                  <th className="px-4 py-3">Fetched At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-[#F4F5F7]">
                {clientSources.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-[#A1A8B6]">
                      No verified public web sources logged yet.
                    </td>
                  </tr>
                ) : (
                  clientSources.map((src) => (
                    <tr key={src.id} className="hover:bg-[#1B1F27]/50">
                      <td className="px-4 py-3 max-w-md">
                        <a
                          href={src.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-[#E5E8EE] hover:underline inline-flex items-center gap-1 break-all"
                        >
                          {src.title || src.domain}
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                        <p className="text-[11px] text-[#7B8494] line-clamp-2 mt-0.5">
                          {src.snippet}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#A1A8B6]">
                        {src.provider}
                      </td>
                      <td className="px-4 py-3 text-[#A1A8B6] max-w-xs truncate">{src.queryUsed}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#7B8494] whitespace-nowrap">
                        {src.fetchedAt ? new Date(src.fetchedAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
