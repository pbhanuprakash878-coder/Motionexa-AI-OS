import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Briefcase,
  Clapperboard,
  Compass,
  FolderKanban,
  Globe,
  Inbox,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Search,
  Settings,
  Sparkles,
  Target,
  UserSearch,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  fetchAutomationStatus,
  saveAutomationConfig,
  sendGmailTestEmailApi,
  startAutomation,
  startBothAutomationsApi,
  stopAllAutomationsApi,
  stopAutomation,
  toggleEmailOutreachApi,
  toggleStrategyApi,
  type AutomationDashboardPayload,
} from '../../lib/automationApi';
import {
  subscribeActivityLogs,
  subscribeAgentApprovals,
  subscribeAgentTasks,
  subscribeAiAgents,
  subscribeAutomationRuns,
  subscribeClients,
  subscribeCompanySettings,
  subscribeEditorApplications,
  subscribeEditorCandidates,
  subscribeInquiries,
  subscribeLeads,
  subscribeNotifications,
  subscribeOutreachMessages,
  subscribeProjects,
  subscribeProspectResearch,
  subscribeRecruitmentActivities,
  subscribeResearchJobs,
  subscribeResearchSources,
  subscribeSuppressionList,
} from '../../lib/firestoreService';
import type {
  ActivityLogRecord,
  AgentApprovalRecord,
  AgentTaskRecord,
  AiAgentRecord,
  AutomationModuleKey,
  AutomationRunRecord,
  ClientRecord,
  CompanySettingsRecord,
  EditorApplicationRecord,
  EditorCandidateRecord,
  InquiryRecord,
  LeadRecord,
  NotificationRecord,
  OsTab,
  OutreachMessageRecord,
  ProjectRecord,
  ProspectResearchRecord,
  RecruitmentActivityRecord,
  ResearchJobRecord,
  ResearchSourceRecord,
  SuppressionEntryRecord,
  UserProfile,
} from '../../types/os';
import { AiAgentsView, SettingsView, TeamRolesView } from './AgentsTeamSettings';
import { AiAssistantDrawer } from './AiAssistantDrawer';
import { AutomationDashboard } from './AutomationDashboard';
import { CeoDashboard } from './CeoDashboard';
import { ClientDiscoveryView } from './ClientDiscoveryView';
import { ClientsManager } from './ClientsManager';
import { CommandPaletteModal } from './CommandPaletteModal';
import { EditorRecruitmentView } from './EditorRecruitmentView';
import { LeadsCrm } from './LeadsCrm';
import { OutreachWorkspace } from './OutreachWorkspace';
import { InquiriesView, ProjectsView } from './ProjectsAndInquiries';
import { StudioToolsView } from './StudioToolsView';

interface OsShellProps {
  profile: UserProfile;
  onExitToSite: () => void;
  onLogout: () => Promise<void>;
}

interface NavItem {
  id: OsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ROLE_LABELS: Record<UserProfile['role'], string> = {
  ceo: 'CEO / Admin',
  operations: 'Operations Manager',
  editor: 'Editor',
  client: 'Client',
};

export function OsShell({ profile, onExitToSite, onLogout }: OsShellProps) {
  const navItems: NavItem[] = useMemo(() => {
    if (profile.role === 'ceo') {
      return [
        { id: 'dashboard', label: 'CEO Dashboard', icon: LayoutDashboard },
        { id: 'automation', label: 'Automation Control', icon: Zap },
        { id: 'outreach', label: 'Outreach Inbox', icon: Mail },
        { id: 'studio_tools', label: 'Studio Tools', icon: Clapperboard },
        { id: 'client_discovery', label: 'Client Discovery', icon: Compass },
        { id: 'leads', label: 'Leads CRM', icon: Target },
        { id: 'clients', label: 'Clients', icon: Briefcase },
        { id: 'projects', label: 'Projects', icon: FolderKanban },
        { id: 'editor_recruitment', label: 'Editor Recruitment', icon: UserSearch },
        { id: 'inquiries', label: 'Website Inquiries', icon: Inbox },
        { id: 'agents', label: 'AI Agents', icon: Bot },
        { id: 'team', label: 'Team & Roles', icon: Users },
        { id: 'settings', label: 'Settings', icon: Settings },
      ];
    }
    if (profile.role === 'operations') {
      return [
        { id: 'projects', label: 'Operations Queue', icon: FolderKanban },
        { id: 'studio_tools', label: 'Studio Tools', icon: Clapperboard },
        { id: 'agents', label: 'AI Operations Agents', icon: Bot },
      ];
    }
    if (profile.role === 'editor') {
      return [{ id: 'projects', label: 'Assigned Projects', icon: FolderKanban }];
    }
    return [
      { id: 'projects', label: 'My Projects', icon: FolderKanban },
      { id: 'agents', label: 'AI Client Assistant', icon: Bot },
    ];
  }, [profile.role]);

  const [activeTab, setActiveTab] = useState<OsTab>(
    profile.role === 'ceo' ? 'dashboard' : 'projects'
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantPrompt, setAssistantPrompt] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [agents, setAgents] = useState<AiAgentRecord[]>([]);
  const [activities, setActivities] = useState<ActivityLogRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [inquiries, setInquiries] = useState<InquiryRecord[]>([]);
  const [settings, setSettings] = useState<CompanySettingsRecord | null>(null);
  const [agentTasks, setAgentTasks] = useState<AgentTaskRecord[]>([]);
  const [agentApprovals, setAgentApprovals] = useState<AgentApprovalRecord[]>([]);
  const [researchJobs, setResearchJobs] = useState<ResearchJobRecord[]>([]);
  const [researchSources, setResearchSources] = useState<ResearchSourceRecord[]>([]);
  const [prospectResearch, setProspectResearch] = useState<ProspectResearchRecord[]>([]);
  const [editorCandidates, setEditorCandidates] = useState<EditorCandidateRecord[]>([]);
  const [editorApplications, setEditorApplications] = useState<EditorApplicationRecord[]>([]);
  const [recruitmentActivities, setRecruitmentActivities] = useState<RecruitmentActivityRecord[]>([]);
  const [outreachMessages, setOutreachMessages] = useState<OutreachMessageRecord[]>([]);
  const [suppressionList, setSuppressionList] = useState<SuppressionEntryRecord[]>([]);
  const [automationRuns, setAutomationRuns] = useState<AutomationRunRecord[]>([]);
  const [automationDashboard, setAutomationDashboard] = useState<AutomationDashboardPayload | null>(null);
  const [automationLoading, setAutomationLoading] = useState(false);
  const [busyAutomationModule, setBusyAutomationModule] = useState<AutomationModuleKey | 'ALL' | 'BOTH' | null>(null);

  useEffect(() => {
    if (!navItems.some((i) => i.id === activeTab)) {
      setActiveTab(navItems[0].id);
    }
  }, [navItems, activeTab]);

  useEffect(() => {
    const unsubs: Array<() => void> = [];

    unsubs.push(subscribeProjects(profile.role, profile.uid, setProjects));
    unsubs.push(subscribeNotifications(profile.role, profile.uid, setNotifications));
    unsubs.push(subscribeAgentTasks(profile.role, profile.uid, setAgentTasks));
    unsubs.push(subscribeAgentApprovals(profile.role, profile.uid, setAgentApprovals));

    if (profile.role === 'ceo' || profile.role === 'client') {
      unsubs.push(subscribeClients(profile.role, profile.uid, setClients));
    }

    if (profile.role === 'ceo') {
      unsubs.push(subscribeLeads(setLeads));
      unsubs.push(subscribeAiAgents(setAgents));
      unsubs.push(subscribeActivityLogs(setActivities));
      unsubs.push(subscribeCompanySettings(setSettings));
      unsubs.push(subscribeInquiries(setInquiries));
      unsubs.push(subscribeResearchJobs(setResearchJobs));
      unsubs.push(subscribeResearchSources(setResearchSources));
      unsubs.push(subscribeProspectResearch(setProspectResearch));
      unsubs.push(subscribeEditorCandidates(setEditorCandidates));
      unsubs.push(subscribeEditorApplications(setEditorApplications));
      unsubs.push(subscribeRecruitmentActivities(setRecruitmentActivities));
      unsubs.push(subscribeOutreachMessages(setOutreachMessages));
      unsubs.push(subscribeSuppressionList(setSuppressionList));
      unsubs.push(subscribeAutomationRuns(setAutomationRuns));
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [profile.role, profile.uid]);

  const refreshAutomationStatus = async () => {
    if (profile.role !== 'ceo') return;
    setAutomationLoading(true);
    try {
      const status = await fetchAutomationStatus();
      setAutomationDashboard(status);
    } catch {
      // Keep previous status if transiently offline
    } finally {
      setAutomationLoading(false);
    }
  };

  // Load initial persistent server-side automation state and keep CEO runtime session refreshed
  useEffect(() => {
    if (profile.role !== 'ceo') return;
    void refreshAutomationStatus();
    const timer = window.setInterval(() => {
      void fetchAutomationStatus()
        .then(setAutomationDashboard)
        .catch(() => {});
    }, 45_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.role, profile.uid]);

  const currentAutomationWorkspace = {
    leads,
    prospectResearch,
    editorCandidates,
    editorApplications,
    clients,
    projects,
    inquiries,
    outreachMessages,
    suppressionList,
  };

  const handleStartAutomation = async (
    moduleKey: AutomationModuleKey
  ): Promise<{ ok: boolean; message: string }> => {
    setBusyAutomationModule(moduleKey);
    try {
      const res = await startAutomation(moduleKey, currentAutomationWorkspace);
      setAutomationDashboard(res.dashboard);
      return { ok: res.ok, message: res.message };
    } catch (err) {
      await refreshAutomationStatus();
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to start automation.',
      };
    } finally {
      setBusyAutomationModule(null);
    }
  };

  const handleStopAutomation = async (
    moduleKey: AutomationModuleKey
  ): Promise<{ ok: boolean; message: string }> => {
    setBusyAutomationModule(moduleKey);
    try {
      const res = await stopAutomation(moduleKey, currentAutomationWorkspace);
      setAutomationDashboard(res.dashboard);
      return { ok: true, message: res.message };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to stop automation.',
      };
    } finally {
      setBusyAutomationModule(null);
    }
  };

  const handleStopAllAutomations = async (): Promise<{ ok: boolean; message: string }> => {
    setBusyAutomationModule('ALL');
    try {
      const res = await stopAllAutomationsApi(currentAutomationWorkspace);
      setAutomationDashboard(res.dashboard);
      return { ok: true, message: res.message };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to stop all automations.',
      };
    } finally {
      setBusyAutomationModule(null);
    }
  };

  const handleStartBothAutomations = async (): Promise<{ ok: boolean; message: string }> => {
    setBusyAutomationModule('BOTH');
    try {
      const res = await startBothAutomationsApi(currentAutomationWorkspace);
      setAutomationDashboard(res.dashboard);
      return { ok: res.ok, message: res.message };
    } catch (err) {
      await refreshAutomationStatus();
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to start both automations.',
      };
    } finally {
      setBusyAutomationModule(null);
    }
  };

  const handleToggleEmailOutreach = async (
    paused: boolean
  ): Promise<{ ok: boolean; message: string }> => {
    try {
      const res = await toggleEmailOutreachApi(paused);
      setAutomationDashboard(res.dashboard);
      return { ok: true, message: res.message };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to toggle instant Gmail sending.',
      };
    }
  };

  const handleToggleStrategy = async (strategyId: string, enabled: boolean): Promise<void> => {
    try {
      const updated = await toggleStrategyApi(strategyId, enabled);
      setAutomationDashboard(updated);
    } catch {
      await refreshAutomationStatus();
    }
  };

  const handleSendGmailTest = async (
    targetEmail?: string
  ): Promise<{ ok: boolean; message: string }> => {
    try {
      const res = await sendGmailTestEmailApi(targetEmail);
      if (res.dashboard) setAutomationDashboard(res.dashboard);
      return { ok: res.ok, message: res.message };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Live Gmail test email failed.',
      };
    }
  };

  const handleSaveAutomationConfig = async (
    moduleKey: AutomationModuleKey,
    patch: Parameters<typeof saveAutomationConfig>[1]
  ): Promise<{ ok: boolean; message: string }> => {
    try {
      const updated = await saveAutomationConfig(moduleKey, patch);
      setAutomationDashboard(updated);
      return { ok: true, message: `Saved persistent server rules for ${moduleKey}.` };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to save automation rules.',
      };
    }
  };

  if (profile.status === 'suspended') {
    return (
      <div className="min-h-screen bg-[#090A0C] text-[#F4F5F7] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#13161B] border border-white/[0.10] rounded-xl p-8 space-y-4">
          <h1 className="font-display text-xl font-bold text-[#F4F5F7]">Account Suspended</h1>
          <p className="text-sm text-[#A1A8B6]">
            Your Motionexa OS access is currently suspended. Contact the Motionexa administrator for assistance.
          </p>
          <button
            type="button"
            onClick={onLogout}
            className="px-4 py-2 bg-[#F4F5F7] text-[#090A0C] font-semibold text-sm rounded-lg cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const currentNavLabel = navItems.find((i) => i.id === activeTab)?.label || 'Workspace';
  const currency = settings?.currency || 'USD';
  const newInquiriesCount = inquiries.filter((i) => i.status === 'new').length;
  const pendingOutreachCount = outreachMessages.filter(
    (m) => m.status === 'draft' || m.status === 'pending_approval'
  ).length;

  return (
    <div className="min-h-screen bg-[#090A0C] text-[#F4F5F7] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0E1014] border-r border-white/[0.08]">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-white/[0.08]">
          <img
            src="/assets/aistudio/logo_9b03dbc3.png"
            alt="Motionexa"
            className="w-8 h-8 rounded-lg object-cover border border-white/[0.13] shrink-0"
          />
          <span className="font-display text-sm font-extrabold tracking-tight text-[#F4F5F7] whitespace-nowrap">
            MOTIONEXA OS
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#F4F5F7] text-[#090A0C] font-semibold'
                    : 'text-[#A1A8B6] hover:text-[#F4F5F7] hover:bg-[#13161B]'
                }`}
              >
                <span className="flex items-center gap-3 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'inquiries' && newInquiriesCount > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-[#090A0C]' : 'text-[#E5E8EE]'
                    }`}
                  >
                    {newInquiriesCount}
                  </span>
                )}
                {item.id === 'outreach' && pendingOutreachCount > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-[#090A0C]' : 'text-amber-300'
                    }`}
                  >
                    {pendingOutreachCount}
                  </span>
                )}
                {item.id === 'automation' && (
                  <span
                    className={`font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded ${
                      (automationDashboard?.totals.activeModulesCount ?? 0) > 0
                        ? active
                          ? 'bg-emerald-600 text-white'
                          : 'bg-emerald-500/20 text-emerald-300'
                        : active
                        ? 'text-[#090A0C]/70'
                        : 'text-[#6F7787]'
                    }`}
                  >
                    {(automationDashboard?.totals.activeModulesCount ?? 0) > 0
                      ? `${automationDashboard?.totals.activeModulesCount} ON`
                      : 'OFF'}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/[0.08] space-y-3">
          <div className="px-2">
            <p className="text-xs font-semibold text-[#F4F5F7] truncate">{profile.displayName}</p>
            <p className="text-[11px] text-[#7B8494] truncate">
              {ROLE_LABELS[profile.role]} · {profile.email}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onExitToSite}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              Website
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/75" onClick={() => setSidebarOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-[#0E1014] border-r border-white/[0.08] flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <img
                  src="/assets/aistudio/logo_9b03dbc3.png"
                  alt="Motionexa"
                  className="w-8 h-8 rounded-lg object-cover border border-white/[0.13]"
                />
                <span className="font-display text-sm font-extrabold text-[#F4F5F7]">MOTIONEXA OS</span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="p-1.5 text-[#A1A8B6] hover:text-[#F4F5F7]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active
                        ? 'bg-[#F4F5F7] text-[#090A0C] font-semibold'
                        : 'text-[#A1A8B6] hover:text-[#F4F5F7]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/[0.08] space-y-2">
              <button
                type="button"
                onClick={onExitToSite}
                className="w-full py-2 bg-[#13161B] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
              >
                Public Website
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="w-full py-2 bg-[#13161B] border border-white/[0.10] rounded-lg text-xs text-[#A1A8B6]"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-[#090A0C]/90 backdrop-blur border-b border-white/[0.08] px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 text-[#E5E8EE] hover:text-[#F4F5F7] border border-white/[0.10] rounded-lg"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs sm:text-sm text-[#A1A8B6] truncate">
              <span>{settings?.companyName || 'Motionexa Agency'}</span>
              <span className="mx-2 text-[#5E6675]">/</span>
              <span className="text-[#F4F5F7] font-medium">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs text-[#A1A8B6] shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.10] rounded-lg text-xs text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
              title="Quick Search & Commands (Ctrl/Cmd + K)"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Search</span>
              <span className="hidden md:inline font-mono text-[10px] text-[#7B8494]">⌘K</span>
            </button>

            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] rounded-lg text-xs font-semibold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Assistant</span>
            </button>

            <span className="hidden lg:inline font-medium text-[#E5E8EE] pl-1">
              {ROLE_LABELS[profile.role]}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && profile.role === 'ceo' && (
            <CeoDashboard
              profile={profile}
              leads={leads}
              clients={clients}
              projects={projects}
              agents={agents}
              activities={activities}
              notifications={notifications}
              inquiries={inquiries}
              settings={settings}
              onSelectTab={setActiveTab}
            />
          )}

          {activeTab === 'automation' && profile.role === 'ceo' && (
            <AutomationDashboard
              automationDashboard={automationDashboard}
              automationRuns={automationRuns}
              leads={leads}
              prospectResearch={prospectResearch}
              researchJobs={researchJobs}
              researchSources={researchSources}
              outreachMessages={outreachMessages}
              suppressionList={suppressionList}
              clients={clients}
              editorCandidates={editorCandidates}
              editorApplications={editorApplications}
              loading={automationLoading}
              busyModule={busyAutomationModule}
              onRefresh={refreshAutomationStatus}
              onStartModule={handleStartAutomation}
              onStartBoth={handleStartBothAutomations}
              onStopModule={handleStopAutomation}
              onStopAll={handleStopAllAutomations}
              onToggleEmailOutreach={handleToggleEmailOutreach}
              onToggleStrategy={handleToggleStrategy}
              onSendGmailTest={handleSendGmailTest}
              onSaveConfig={handleSaveAutomationConfig}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'outreach' && profile.role === 'ceo' && (
            <OutreachWorkspace
              profile={profile}
              leads={leads}
              clients={clients}
              editorCandidates={editorCandidates}
              editorApplications={editorApplications}
              outreachMessages={outreachMessages}
              suppressionList={suppressionList}
              onOpenSettings={() => setActiveTab('settings')}
            />
          )}

          {activeTab === 'studio_tools' &&
            (profile.role === 'ceo' || profile.role === 'operations') && (
              <StudioToolsView
                profile={profile}
                currency={currency}
                leads={leads}
                clients={clients}
                projects={projects}
                outreachMessages={outreachMessages}
                onSelectTab={setActiveTab}
              />
            )}

          {activeTab === 'client_discovery' && profile.role === 'ceo' && (
            <ClientDiscoveryView
              profile={profile}
              leads={leads}
              jobs={researchJobs}
              sources={researchSources}
              prospects={prospectResearch}
              onJumpToLeads={() => setActiveTab('leads')}
              onJumpToApprovals={() => setActiveTab('agents')}
              automationDashboard={automationDashboard}
              busyAutomationModule={busyAutomationModule === 'BOTH' ? 'ALL' : busyAutomationModule}
              onStartAutomation={handleStartAutomation}
              onStopAutomation={handleStopAutomation}
              onOpenAutomationCenter={() => setActiveTab('automation')}
            />
          )}

          {activeTab === 'leads' && profile.role === 'ceo' && (
            <LeadsCrm
              profile={profile}
              leads={leads}
              onJumpToClients={() => setActiveTab('clients')}
              automationDashboard={automationDashboard}
              busyAutomationModule={busyAutomationModule === 'BOTH' ? 'ALL' : busyAutomationModule}
              onStartAutomation={handleStartAutomation}
              onStopAutomation={handleStopAutomation}
              onOpenAutomationCenter={() => setActiveTab('automation')}
            />
          )}

          {activeTab === 'clients' && profile.role === 'ceo' && (
            <ClientsManager
              profile={profile}
              clients={clients}
              currency={currency}
              onJumpToProjects={() => setActiveTab('projects')}
            />
          )}

          {activeTab === 'projects' && (
            <ProjectsView
              profile={profile}
              projects={projects}
              clients={clients}
              currency={currency}
            />
          )}

          {activeTab === 'editor_recruitment' && profile.role === 'ceo' && (
            <EditorRecruitmentView
              profile={profile}
              jobs={researchJobs}
              candidates={editorCandidates}
              applications={editorApplications}
              activities={recruitmentActivities}
              onJumpToApprovals={() => setActiveTab('agents')}
              automationDashboard={automationDashboard}
              busyAutomationModule={busyAutomationModule === 'BOTH' ? 'ALL' : busyAutomationModule}
              onStartAutomation={handleStartAutomation}
              onStopAutomation={handleStopAutomation}
              onOpenAutomationCenter={() => setActiveTab('automation')}
            />
          )}

          {activeTab === 'inquiries' && profile.role === 'ceo' && (
            <InquiriesView
              profile={profile}
              inquiries={inquiries}
              onJumpToLeads={() => setActiveTab('leads')}
            />
          )}

          {activeTab === 'agents' && profile.role !== 'editor' && (
            <AiAgentsView
              profile={profile}
              agents={agents}
              leads={leads}
              clients={clients}
              projects={projects}
              inquiries={inquiries}
              settings={settings}
              tasks={agentTasks}
              approvals={agentApprovals}
            />
          )}

          {activeTab === 'team' && profile.role === 'ceo' && <TeamRolesView profile={profile} />}

          {activeTab === 'settings' && profile.role === 'ceo' && (
            <SettingsView profile={profile} settings={settings} />
          )}
        </main>
      </div>

      {/* Global Motionexa AI Assistant Drawer */}
      <AiAssistantDrawer
        open={assistantOpen}
        initialPrompt={assistantPrompt}
        onClearInitialPrompt={() => setAssistantPrompt(null)}
        onClose={() => setAssistantOpen(false)}
        profile={profile}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        leads={leads}
        clients={clients}
        projects={projects}
        inquiries={inquiries}
        approvals={agentApprovals}
        outreachMessages={outreachMessages}
        editorCandidates={editorCandidates}
        editorApplications={editorApplications}
        settings={settings}
      />

      {/* Global Ctrl/Cmd + K Command Palette */}
      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        profile={profile}
        navItems={navItems}
        leads={leads}
        clients={clients}
        projects={projects}
        outreachMessages={outreachMessages}
        editorCandidates={editorCandidates}
        onSelectTab={setActiveTab}
        onAskAi={(prompt) => {
          setAssistantPrompt(prompt);
          setAssistantOpen(true);
        }}
      />
    </div>
  );
}
