import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bell, Check, Pause, Play, Plus } from 'lucide-react';
import {
  createNotification,
  markNotificationRead,
  toggleAiAgentStatus,
} from '../../lib/firestoreService';
import {
  formatCurrency,
  type ActivityLogRecord,
  type AiAgentRecord,
  type ClientRecord,
  type CompanySettingsRecord,
  type InquiryRecord,
  type LeadRecord,
  type NotificationRecord,
  type NotificationSeverity,
  type OsTab,
  type ProjectRecord,
  type UserProfile,
} from '../../types/os';

interface CeoDashboardProps {
  profile: UserProfile;
  leads: LeadRecord[];
  clients: ClientRecord[];
  projects: ProjectRecord[];
  agents: AiAgentRecord[];
  activities: ActivityLogRecord[];
  notifications: NotificationRecord[];
  inquiries: InquiryRecord[];
  settings: CompanySettingsRecord | null;
  onSelectTab: (tab: OsTab) => void;
}

const CHART_PRIMARY = '#E5E7EB';
const CHART_SECONDARY = '#64748B';
const CHART_MUTED = '#94A3B8';
const CHART_EMERALD = '#22C55E';
const CHART_AMBER = '#F59E0B';
const CHART_DANGER = '#EF4444';

function isToday(ts?: { toDate?: () => Date } | null): boolean {
  if (!ts || typeof ts.toDate !== 'function') return false;
  const d = ts.toDate();
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function isPastDate(dateStr: string): boolean {
  if (!dateStr) return false;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return parsed < today;
}

export function CeoDashboard({
  profile,
  leads,
  clients,
  projects,
  agents,
  activities,
  notifications,
  inquiries,
  settings,
  onSelectTab,
}: CeoDashboardProps) {
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');
  const [notifSeverity, setNotifSeverity] = useState<NotificationSeverity>('info');
  const [savingNotif, setSavingNotif] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const currency = settings?.currency || 'USD';

  const metrics = useMemo(() => {
    const totalLeads = leads.length;
    const leadsToday = leads.filter((l) => isToday(l.createdAt)).length;
    const qualifiedLeads = leads.filter((l) =>
      ['QUALIFIED', 'MESSAGE READY', 'APPROVED', 'CONTACTED', 'REPLIED', 'INTERESTED', 'CONVERTED'].includes(
        l.outreachStatus
      )
    ).length;
    const outreachSent = leads.filter((l) =>
      ['CONTACTED', 'REPLIED', 'INTERESTED', 'CONVERTED'].includes(l.outreachStatus)
    ).length;
    const emailReplies = leads.filter((l) =>
      ['REPLIED', 'INTERESTED', 'CONVERTED'].includes(l.outreachStatus)
    ).length;
    const interestedProspects = leads.filter((l) => l.outreachStatus === 'INTERESTED').length;

    const newClients = clients.filter((c) => c.status === 'onboarding' || c.status === 'active').length;
    const activeProjects = projects.filter((p) =>
      ['ASSIGNED', 'IN PROGRESS', 'SUBMITTED', 'QUALITY CHECK', 'REVISION REQUIRED', 'PREVIEW SENT', 'CLIENT APPROVAL'].includes(
        p.status
      )
    ).length;
    const completedProjects = projects.filter((p) => p.status === 'COMPLETED').length;
    const pendingProjects = projects.filter((p) =>
      ['NEW', 'PAYMENT PENDING', 'READY FOR ASSIGNMENT'].includes(p.status)
    ).length;
    const delayedProjects = projects.filter(
      (p) => !['COMPLETED', 'CANCELLED'].includes(p.status) && isPastDate(p.deadline)
    ).length;

    const totalRevenue = projects
      .filter((p) => p.paymentStatus === 'paid')
      .reduce((acc, p) => acc + (Number(p.agreedPrice) || 0), 0);
    const pendingClientPayments = projects
      .filter((p) => p.paymentStatus !== 'paid' && p.status !== 'CANCELLED')
      .reduce((acc, p) => acc + (Number(p.agreedPrice) || 0), 0);
    const editorPayouts = projects
      .filter((p) => p.status !== 'CANCELLED')
      .reduce((acc, p) => acc + (Number(p.editorPayout) || 0), 0);
    const monthlyExpenses = Number(settings?.monthlyOperatingExpenses || 0);
    const netProfit = totalRevenue - editorPayouts - monthlyExpenses;

    const activeAgents = agents.filter((a) => a.status === 'active').length;
    const newInquiries = inquiries.filter((i) => i.status === 'new').length;

    return {
      totalLeads,
      leadsToday,
      qualifiedLeads,
      outreachSent,
      emailReplies,
      interestedProspects,
      newClients,
      activeProjects,
      completedProjects,
      pendingProjects,
      delayedProjects,
      totalRevenue,
      pendingClientPayments,
      editorPayouts,
      monthlyExpenses,
      netProfit,
      activeAgents,
      newInquiries,
    };
  }, [leads, clients, projects, agents, settings, inquiries]);

  const dailyActivityData = useMemo(() => {
    const days: Array<{ label: string; key: string; events: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      days.push({
        label: d.toLocaleDateString('en-US', { weekday: 'short' }),
        key,
        events: 0,
      });
    }
    activities.forEach((log) => {
      if (!log.createdAt || typeof log.createdAt.toDate !== 'function') return;
      const d = log.createdAt.toDate();
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const match = days.find((day) => day.key === key);
      if (match) match.events += 1;
    });
    return days;
  }, [activities]);

  const weeklyLeadsData = useMemo(() => {
    const days: Array<{ label: string; key: string; leads: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      days.push({
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        key,
        leads: 0,
      });
    }
    leads.forEach((lead) => {
      if (!lead.createdAt || typeof lead.createdAt.toDate !== 'function') return;
      const d = lead.createdAt.toDate();
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const match = days.find((day) => day.key === key);
      if (match) match.leads += 1;
    });
    return days;
  }, [leads]);

  const monthlyRevenueData = useMemo(() => {
    const months: Array<{ label: string; key: string; revenue: number; payouts: number }> = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      months.push({
        label: d.toLocaleDateString('en-US', { month: 'short' }),
        key,
        revenue: 0,
        payouts: 0,
      });
    }
    projects.forEach((p) => {
      if (!p.createdAt || typeof p.createdAt.toDate !== 'function') return;
      const d = p.createdAt.toDate();
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const match = months.find((m) => m.key === key);
      if (match && p.status !== 'CANCELLED') {
        if (p.paymentStatus === 'paid') match.revenue += Number(p.agreedPrice) || 0;
        match.payouts += Number(p.editorPayout) || 0;
      }
    });
    return months;
  }, [projects]);

  const projectStatusData = useMemo(() => {
    return [
      { name: 'Pending', count: metrics.pendingProjects, fill: CHART_MUTED },
      { name: 'Active', count: metrics.activeProjects, fill: CHART_PRIMARY },
      { name: 'Completed', count: metrics.completedProjects, fill: CHART_EMERALD },
      { name: 'Delayed', count: metrics.delayedProjects, fill: CHART_DANGER },
    ];
  }, [metrics]);

  const editorPerformanceData = useMemo(() => {
    const map = new Map<string, { editor: string; active: number; completed: number }>();
    projects.forEach((p) => {
      const key = p.editorUid && p.editorUid !== 'unassigned' ? p.editorUid.slice(0, 10) : 'Unassigned';
      const entry = map.get(key) || { editor: key, active: 0, completed: 0 };
      if (p.status === 'COMPLETED') entry.completed += 1;
      else if (p.status !== 'CANCELLED') entry.active += 1;
      map.set(key, entry);
    });
    return Array.from(map.values()).slice(0, 6);
  }, [projects]);

  const handleToggleAgent = async (agent: AiAgentRecord) => {
    setActionError(null);
    setBusyAgentId(agent.id);
    try {
      await toggleAiAgentStatus(agent, profile);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update agent state.');
    } finally {
      setBusyAgentId(null);
    }
  };

  const handleCreateNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifMessage.trim()) return;
    setSavingNotif(true);
    setActionError(null);
    try {
      await createNotification(
        {
          recipientUid: profile.uid,
          title: notifTitle,
          message: notifMessage,
          severity: notifSeverity,
        },
        profile
      );
      setNotifTitle('');
      setNotifMessage('');
      setNotifOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to create alert.');
    } finally {
      setSavingNotif(false);
    }
  };

  const tooltipStyle = {
    backgroundColor: '#13161B',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    borderRadius: 8,
    fontSize: 12,
    color: '#F4F5F7',
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
            Executive Overview
          </h1>
          <p className="mt-1 text-sm text-[#A1A8B6]">
            Live business metrics calculated directly from Firestore records. Zero sample figures.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectTab('leads')}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.10] text-[#F4F5F7] text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#E5E8EE]" />
            Add Lead
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('clients')}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Onboard Client
          </button>
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-sm text-[#F4F5F7]">
          {actionError}
        </div>
      )}

      {/* Primary KPI Grid */}
      <section aria-label="Financial and project metrics">
        <h2 className="text-xs font-semibold text-[#7B8494] mb-3">Revenue, Operations &amp; Delivery</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: 'Total Revenue (Paid)', value: formatCurrency(metrics.totalRevenue, currency), accent: true },
            { label: 'Pending Client Payments', value: formatCurrency(metrics.pendingClientPayments, currency) },
            { label: 'Editor Payouts', value: formatCurrency(metrics.editorPayouts, currency) },
            { label: 'Monthly Expenses', value: formatCurrency(metrics.monthlyExpenses, currency) },
            { label: 'Net Profit', value: formatCurrency(metrics.netProfit, currency), accent: metrics.netProfit > 0 },
            { label: 'Active Projects', value: String(metrics.activeProjects) },
            { label: 'Completed Projects', value: String(metrics.completedProjects) },
            { label: 'Pending / Delayed', value: `${metrics.pendingProjects} / ${metrics.delayedProjects}` },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5"
            >
              <p className="text-xs text-[#A1A8B6]">{stat.label}</p>
              <p
                className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
                  stat.accent ? 'text-[#E5E8EE]' : 'text-[#F4F5F7]'
                }`}
              >
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Secondary KPI Grid */}
      <section aria-label="Sales pipeline metrics">
        <h2 className="text-xs font-semibold text-[#7B8494] mb-3">Sales Pipeline, Clients &amp; AI Agents</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {[
            { label: 'Total Leads', value: metrics.totalLeads },
            { label: 'Leads Today', value: metrics.leadsToday },
            { label: 'Qualified', value: metrics.qualifiedLeads },
            { label: 'Contacted', value: metrics.outreachSent },
            { label: 'Replies', value: metrics.emailReplies },
            { label: 'Interested', value: metrics.interestedProspects },
            { label: 'Clients', value: metrics.newClients },
            { label: 'Active Agents', value: `${metrics.activeAgents}/${agents.length}` },
          ].map((item) => (
            <div
              key={item.label}
              className="bg-[#13161B] border border-white/[0.08] rounded-xl px-4 py-3.5"
            >
              <p className="text-[11px] text-[#A1A8B6] truncate">{item.label}</p>
              <p className="mt-1.5 font-mono text-lg font-semibold text-[#F4F5F7] tabular-nums">
                {item.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-sm font-semibold text-[#F4F5F7]">Daily Activity</h3>
              <p className="text-xs text-[#7B8494] mt-0.5">Logged OS actions (last 7 days)</p>
            </div>
            <span className="font-mono text-xs text-[#A1A8B6] tabular-nums">{activities.length} total</span>
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyActivityData}>
                <CartesianGrid stroke="rgba(255,255,255,0.07)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#A1A8B6', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#7B8494', fontSize: 11 }} axisLine={false} tickLine={false} width={28} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="events" fill={CHART_PRIMARY} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-sm font-semibold text-[#F4F5F7]">Weekly Lead Generation</h3>
              <p className="text-xs text-[#7B8494] mt-0.5">New leads captured per day</p>
            </div>
            <span className="font-mono text-xs text-[#A1A8B6] tabular-nums">{leads.length} CRM</span>
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyLeadsData}>
                <CartesianGrid stroke="rgba(255,255,255,0.07)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#A1A8B6', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#7B8494', fontSize: 11 }} axisLine={false} tickLine={false} width={28} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="leads" fill={CHART_SECONDARY} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-sm font-semibold text-[#F4F5F7]">Monthly Revenue &amp; Payouts</h3>
              <p className="text-xs text-[#7B8494] mt-0.5">Paid revenue vs editor cost ({currency})</p>
            </div>
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyRevenueData}>
                <CartesianGrid stroke="rgba(255,255,255,0.07)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#A1A8B6', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#7B8494', fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="revenue" name="Paid Revenue" fill={CHART_PRIMARY} radius={[4, 4, 0, 0]} />
                <Bar dataKey="payouts" name="Editor Payouts" fill={CHART_SECONDARY} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-sm font-semibold text-[#F4F5F7]">Project Status Distribution</h3>
              <p className="text-xs text-[#7B8494] mt-0.5">Real-time counts across production states</p>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('projects')}
              className="text-xs font-medium text-[#E5E8EE] hover:text-[#F4F5F7] cursor-pointer"
            >
              Manage projects
            </button>
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={projectStatusData} layout="vertical">
                <CartesianGrid stroke="rgba(255,255,255,0.07)" strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fill: '#7B8494', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" tick={{ fill: '#F4F5F7', fontSize: 12 }} axisLine={false} tickLine={false} width={76} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                  {projectStatusData.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-sm font-semibold text-[#F4F5F7]">Editor Performance &amp; Assignment Load</h3>
              <p className="text-xs text-[#7B8494] mt-0.5">Active vs completed projects by assignee</p>
            </div>
          </div>
          {editorPerformanceData.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center text-center border border-dashed border-white/[0.10] rounded-lg p-6">
              <p className="text-sm text-[#F4F5F7] font-medium">No project assignments recorded yet</p>
              <p className="text-xs text-[#7B8494] mt-1 max-w-xs">
                Create a project in the Projects tab to track real editor output and delivery load.
              </p>
              <button
                type="button"
                onClick={() => onSelectTab('projects')}
                className="mt-4 px-3.5 py-2 bg-[#1B1F27] hover:bg-[#252B36] border border-white/[0.13] text-xs font-medium text-[#F4F5F7] rounded-lg cursor-pointer"
              >
                Create First Project
              </button>
            </div>
          ) : (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={editorPerformanceData}>
                  <CartesianGrid stroke="rgba(255,255,255,0.07)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="editor" tick={{ fill: '#A1A8B6', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: '#7B8494', fontSize: 11 }} axisLine={false} tickLine={false} width={28} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="active" name="Active" fill={CHART_AMBER} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="completed" name="Completed" fill={CHART_EMERALD} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* AI Agent Controls */}
      <section className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.08]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">AI Agent Control Center</h2>
            <p className="text-xs text-[#A1A8B6] mt-0.5">
              All six agents are connected to the server-side Gemini backend. Pause or activate any agent in real time.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('agents')}
            className="text-xs font-medium text-[#E5E8EE] hover:text-[#F4F5F7] whitespace-nowrap cursor-pointer"
          >
            Open Agent Command Center
          </button>
        </div>

        <div className="mt-4 divide-y divide-white/[0.07]">
          {agents.map((agent) => (
            <div
              key={agent.id}
              className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-3 text-sm">
                  <span className="font-semibold text-[#F4F5F7]">{agent.name}</span>
                  <span className="text-[#5E6675]">·</span>
                  <span
                    className={`text-xs font-medium ${
                      agent.status === 'active' ? 'text-emerald-400' : 'text-[#7B8494]'
                    }`}
                  >
                    {agent.status === 'active' ? 'Active (Gemini Live)' : 'Paused'}
                  </span>
                  <span className="text-[#5E6675]">·</span>
                  <span className="font-mono text-xs text-[#7B8494] tabular-nums">
                    {agent.tasksCompleted} tasks
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#A1A8B6] truncate">{agent.lastActionSummary}</p>
              </div>
              <button
                type="button"
                disabled={busyAgentId === agent.id}
                onClick={() => handleToggleAgent(agent)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  agent.status === 'active'
                    ? 'bg-[#090A0C] border-white/[0.13] text-[#F4F5F7] hover:bg-[#1B1F27]'
                    : 'bg-[#F4F5F7] border-[#F4F5F7] text-[#090A0C] font-semibold hover:bg-[#E2E5EC]'
                }`}
              >
                {agent.status === 'active' ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Pause Agent
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    Activate Agent
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Bottom Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-[#F4F5F7]">Recent Activities</h2>
            <span className="font-mono text-xs text-[#7B8494] tabular-nums">
              {activities.length} logged
            </span>
          </div>
          {activities.length === 0 ? (
            <p className="text-sm text-[#7B8494] py-8 text-center">
              No business events recorded yet. Actions across Leads, Clients, and Projects appear here automatically.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.07] max-h-80 overflow-y-auto pr-1">
              {activities.slice(0, 12).map((log) => (
                <div key={log.id} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm text-[#F4F5F7] font-medium truncate">{log.action}</p>
                    <span className="font-mono text-[11px] text-[#7B8494] shrink-0 tabular-nums">
                      {log.createdAt && typeof log.createdAt.toDate === 'function'
                        ? log.createdAt.toDate().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                        : 'Now'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#A1A8B6]">
                    {log.actorName} · {log.details}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#E5E8EE]" />
              <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
                Important Notifications
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              className="text-xs font-medium text-[#E5E8EE] hover:text-[#F4F5F7] cursor-pointer"
            >
              {notifOpen ? 'Cancel' : 'New Reminder'}
            </button>
          </div>

          {metrics.newInquiries > 0 && (
            <div className="mb-4 p-3.5 bg-[#1B1F27] border border-white/[0.13] rounded-lg flex items-center justify-between gap-3">
              <p className="text-xs text-[#F4F5F7]">
                <span className="font-semibold text-[#E5E8EE]">{metrics.newInquiries}</span> new website{' '}
                {metrics.newInquiries === 1 ? 'inquiry' : 'inquiries'} waiting for review.
              </p>
              <button
                type="button"
                onClick={() => onSelectTab('inquiries')}
                className="text-xs font-semibold text-[#E5E8EE] hover:text-[#F4F5F7] whitespace-nowrap cursor-pointer"
              >
                Review
              </button>
            </div>
          )}

          {notifOpen && (
            <form onSubmit={handleCreateNotification} className="mb-5 p-4 bg-[#090A0C] border border-white/[0.10] rounded-lg space-y-3">
              <input
                type="text"
                required
                maxLength={140}
                value={notifTitle}
                onChange={(e) => setNotifTitle(e.target.value)}
                placeholder="Reminder title (e.g., Follow up with client invoice)"
                className="w-full px-3 py-2 bg-[#13161B] border border-white/[0.10] focus:border-white/40 rounded-md text-xs text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
              />
              <textarea
                required
                rows={2}
                maxLength={500}
                value={notifMessage}
                onChange={(e) => setNotifMessage(e.target.value)}
                placeholder="Details..."
                className="w-full px-3 py-2 bg-[#13161B] border border-white/[0.10] focus:border-white/40 rounded-md text-xs text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
              />
              <div className="flex items-center justify-between gap-3">
                <select
                  value={notifSeverity}
                  onChange={(e) => setNotifSeverity(e.target.value as NotificationSeverity)}
                  className="px-3 py-1.5 bg-[#13161B] border border-white/[0.10] rounded-md text-xs text-[#F4F5F7] outline-none"
                >
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="urgent">Urgent</option>
                </select>
                <button
                  type="submit"
                  disabled={savingNotif}
                  className="px-3.5 py-1.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-xs rounded-md cursor-pointer"
                >
                  {savingNotif ? 'Saving...' : 'Save Alert'}
                </button>
              </div>
            </form>
          )}

          {notifications.length === 0 ? (
            <p className="text-sm text-[#7B8494] py-8 text-center">
              No active notifications. Create a reminder above or wait for Stage 5 automated alerts.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.07] max-h-72 overflow-y-auto pr-1">
              {notifications.map((n) => (
                <div key={n.id} className="py-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm">
                      <span className={n.read ? 'text-[#7B8494]' : 'text-[#F4F5F7] font-medium'}>
                        {n.title}
                      </span>
                      <span className="text-[#5E6675]">·</span>
                      <span
                        className={`text-xs ${
                          n.severity === 'urgent'
                            ? 'text-red-300'
                            : n.severity === 'warning'
                            ? 'text-amber-300'
                            : 'text-[#7B8494]'
                        }`}
                      >
                        {n.severity}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#A1A8B6]">{n.message}</p>
                  </div>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => markNotificationRead(n.id)}
                      title="Mark read"
                      className="p-1.5 text-[#A1A8B6] hover:text-emerald-400 rounded border border-white/[0.10] shrink-0 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
