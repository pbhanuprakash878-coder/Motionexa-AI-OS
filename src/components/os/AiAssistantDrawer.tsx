import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Check,
  Copy,
  Loader2,
  MailPlus,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  sendAssistantChatMessage,
  type AssistantActionSuggestion,
} from '../../lib/assistantApi';
import { createOutreachMessage } from '../../lib/firestoreService';
import { PRIMARY_AGENCY_EMAIL } from '../../lib/gmailOAuthClient';
import type {
  AgentApprovalRecord,
  ClientRecord,
  CompanySettingsRecord,
  EditorApplicationRecord,
  EditorCandidateRecord,
  InquiryRecord,
  LeadRecord,
  OsTab,
  OutreachMessageRecord,
  ProjectRecord,
  UserProfile,
} from '../../types/os';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: AssistantActionSuggestion[];
  followUps?: string[];
  meta?: string;
  createdAt: string;
}

interface AiAssistantDrawerProps {
  open: boolean;
  initialPrompt?: string | null;
  onClearInitialPrompt?: () => void;
  onClose: () => void;
  profile: UserProfile;
  activeTab: OsTab;
  onSelectTab: (tab: OsTab) => void;
  leads: LeadRecord[];
  clients: ClientRecord[];
  projects: ProjectRecord[];
  inquiries: InquiryRecord[];
  approvals: AgentApprovalRecord[];
  outreachMessages: OutreachMessageRecord[];
  editorCandidates: EditorCandidateRecord[];
  editorApplications: EditorApplicationRecord[];
  settings: CompanySettingsRecord | null;
}

function getContextualPrompts(role: UserProfile['role'], activeTab: OsTab): string[] {
  if (role === 'client') {
    return [
      'Summarize the status of my active projects',
      'Help me write clear revision notes for my editor',
      'What details make a strong video editing brief?',
    ];
  }
  if (role === 'editor') {
    return [
      'List my assigned projects ordered by deadline',
      'Give me a fast QA checklist before submitting a cut',
      'Suggest pacing improvements for short-form retention',
    ];
  }
  if (role === 'operations') {
    return [
      'Audit all projects for deadline or revision bottlenecks',
      'Which projects are ready for editor assignment?',
      'Draft a weekly production status update for clients',
    ];
  }

  // CEO contextual prompts based on current screen
  switch (activeTab) {
    case 'outreach':
      return [
        'Summarize unread replies, pending approvals, and overdue follow-ups',
        'Write a crisp follow-up email template for prospects who have not replied',
        'How should I prioritize outreach across leads today?',
      ];
    case 'leads':
    case 'client_discovery':
      return [
        'Which top 3 leads in my CRM should I prioritize right now and why?',
        'Draft a cold outreach pitch angle for YouTubers & podcasters',
        'Analyze my lead conversion funnel and spot drop-offs',
      ];
    case 'projects':
    case 'clients':
      return [
        'Audit delayed projects, unpaid invoices, and editor workload',
        'Draft a retainer upsell pitch for active clients',
        'Summarize paid revenue vs pending payments right now',
      ];
    case 'editor_recruitment':
      return [
        'Compare my shortlisted editor candidates and applications',
        'Design a 48-hour test edit assignment for a short-form editor',
        'Draft a recruitment invite email for top video editors',
      ];
    default:
      return [
        'Give me my executive daily CEO briefing across the whole agency',
        'Where are the biggest revenue or delivery bottlenecks right now?',
        'Suggest 3 highest-leverage actions I should take today',
      ];
  }
}

export function AiAssistantDrawer({
  open,
  initialPrompt,
  onClearInitialPrompt,
  onClose,
  profile,
  activeTab,
  onSelectTab,
  leads,
  clients,
  projects,
  inquiries,
  approvals,
  outreachMessages,
  editorCandidates,
  editorApplications,
  settings,
}: AiAssistantDrawerProps) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [queuedDraftId, setQueuedDraftId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Build compact, strictly role-scoped live workspace snapshot
  const workspaceSnapshot = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const activeProjects = projects.filter((p) => !['COMPLETED', 'CANCELLED'].includes(p.status));
    const delayedProjects = activeProjects.filter((p) => p.deadline && p.deadline < today);

    if (profile.role === 'client' || profile.role === 'editor') {
      return {
        today,
        role: profile.role,
        projectsCount: projects.length,
        projects: projects.slice(0, 20).map((p) => ({
          code: p.projectCode,
          title: p.title,
          service: p.serviceType,
          status: p.status,
          deadline: p.deadline,
          revisionsUsed: p.revisionsUsed,
          revisionLimit: p.revisionLimit,
        })),
      };
    }

    if (profile.role === 'operations') {
      return {
        today,
        role: 'operations',
        activeProjectsCount: activeProjects.length,
        delayedProjectsCount: delayedProjects.length,
        projects: projects.slice(0, 30).map((p) => ({
          code: p.projectCode,
          title: p.title,
          client: p.clientName,
          status: p.status,
          deadline: p.deadline,
          editorUid: p.editorUid,
          revisions: `${p.revisionsUsed}/${p.revisionLimit}`,
        })),
      };
    }

    // CEO full executive snapshot (bounded & clean)
    const paidRevenue = projects
      .filter((p) => p.paymentStatus === 'paid')
      .reduce((sum, p) => sum + (Number(p.agreedPrice) || 0), 0);
    const pendingPayments = projects
      .filter((p) => p.paymentStatus !== 'paid' && p.status !== 'CANCELLED')
      .reduce((sum, p) => sum + (Number(p.agreedPrice) || 0), 0);
    const totalEditorPayouts = projects
      .filter((p) => p.status !== 'CANCELLED')
      .reduce((sum, p) => sum + (Number(p.editorPayout) || 0), 0);

    return {
      today,
      currency: settings?.currency || 'USD',
      financials: {
        paidRevenue,
        pendingPayments,
        totalEditorPayouts,
        monthlyOperatingExpenses: Number(settings?.monthlyOperatingExpenses || 0),
        netProfit: paidRevenue - totalEditorPayouts - Number(settings?.monthlyOperatingExpenses || 0),
      },
      counts: {
        leads: leads.length,
        clients: clients.length,
        projectsTotal: projects.length,
        projectsActive: activeProjects.length,
        projectsDelayed: delayedProjects.length,
        newInquiries: inquiries.filter((i) => i.status === 'new').length,
        pendingApprovals: approvals.filter((a) => a.status === 'pending').length,
        outreachDraftsPending: outreachMessages.filter(
          (m) => m.status === 'draft' || m.status === 'pending_approval'
        ).length,
        outreachInboundReplies: outreachMessages.filter((m) => m.direction === 'inbound').length,
        editorCandidates: editorCandidates.length,
        editorApplications: editorApplications.length,
      },
      topLeads: leads.slice(0, 12).map((l) => ({
        brand: l.brandName,
        industry: l.industry,
        score: l.leadScore,
        stage: l.outreachStatus,
        email: l.businessEmail ? 'present' : 'missing',
        nextFollowUp: l.nextFollowUpDate,
      })),
      activeProjects: activeProjects.slice(0, 12).map((p) => ({
        code: p.projectCode,
        title: p.title,
        client: p.clientName,
        status: p.status,
        payment: p.paymentStatus,
        price: p.agreedPrice,
        deadline: p.deadline,
      })),
      recentOutreach: outreachMessages.slice(0, 10).map((m) => ({
        channel: m.channel,
        direction: m.direction,
        status: m.status,
        recipient: m.recipientName || m.toAddress,
        subject: m.subject,
        followUpDueDate: m.followUpDueDate,
      })),
      recentInquiries: inquiries.slice(0, 6).map((i) => ({
        type: i.inquiryType,
        name: i.fullName,
        service: i.serviceOrRole,
        status: i.status,
      })),
    };
  }, [
    profile.role,
    leads,
    clients,
    projects,
    inquiries,
    approvals,
    outreachMessages,
    editorCandidates,
    editorApplications,
    settings,
  ]);

  const quickPrompts = useMemo(
    () => getContextualPrompts(profile.role, activeTab),
    [profile.role, activeTab]
  );

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns, loading]);

  const handleSend = async (promptOverride?: string) => {
    const text = (promptOverride ?? input).trim();
    if (!text || loading) return;

    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = turns.map((t) => ({ role: t.role, content: t.content }));
    setTurns((prev) => [...prev, userTurn]);
    if (!promptOverride) setInput('');
    setLoading(true);
    setError(null);

    try {
      const res = await sendAssistantChatMessage({
        activeTab,
        message: text,
        history: nextHistory,
        workspaceSnapshot,
      });

      const assistantTurn: ChatTurn = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        actions: res.suggestedActions,
        followUps: res.suggestedFollowUpQuestions,
        meta: `${res.modelUsed} · ${res.totalTokens} tokens`,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setTurns((prev) => [...prev, assistantTurn]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Motionexa AI Assistant.');
    } finally {
      setLoading(false);
    }
  };

  // Auto-send prompt forwarded from Command Palette
  useEffect(() => {
    if (open && initialPrompt && initialPrompt.trim()) {
      const text = initialPrompt.trim();
      onClearInitialPrompt?.();
      void handleSend(text);
    }
  }, [open, initialPrompt]);

  const handleCopy = async (turn: ChatTurn) => {
    try {
      await navigator.clipboard.writeText(turn.content);
      setCopiedId(turn.id);
      setTimeout(() => setCopiedId((prev) => (prev === turn.id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSendToOutreachQueue = async (turn: ChatTurn) => {
    if (profile.role !== 'ceo') return;
    try {
      await createOutreachMessage(
        {
          channel: 'email',
          direction: 'outbound',
          status: 'pending_approval',
          fromAddress: PRIMARY_AGENCY_EMAIL,
          toAddress: 'recipient@company.com',
          recipientName: 'Draft from Motionexa AI Assistant',
          subject: 'Motionexa Agency — Draft',
          body: turn.content,
          approvalStatus: 'pending',
          approvedByUid: 'none',
          aiGenerated: true,
        },
        profile
      );
      setQueuedDraftId(turn.id);
      setTimeout(() => setQueuedDraftId((prev) => (prev === turn.id ? null : prev)), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not queue draft to Outreach Inbox.');
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/65" onClick={onClose} />
      <aside
        aria-label="Motionexa AI Assistant"
        className="relative z-10 w-full max-w-lg bg-[#0E1014] border-l border-white/[0.10] flex flex-col h-full shadow-2xl"
      >
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#13161B] border border-white/[0.12] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#F4F5F7]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-[#F4F5F7] truncate">
                Motionexa AI Assistant
              </h2>
              <p className="text-[11px] text-[#7B8494] truncate">
                Live workspace copilot · Free-tier Gemini · Role-scoped
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {turns.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTurns([]);
                  setError(null);
                }}
                title="New conversation"
                className="p-1.5 text-[#A1A8B6] hover:text-[#F4F5F7] hover:bg-[#13161B] rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Assistant"
              className="p-1.5 text-[#A1A8B6] hover:text-[#F4F5F7] hover:bg-[#13161B] rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Conversation Feed */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-4">
          {turns.length === 0 ? (
            <div className="space-y-5 py-4">
              <div className="p-4 rounded-xl bg-[#13161B] border border-white/[0.08] space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F4F5F7]">
                  <Bot className="w-4 h-4 text-[#A1A8B6]" />
                  Ready to help across your live agency data
                </div>
                <p className="text-xs text-[#A1A8B6] leading-relaxed">
                  Ask about revenue, delayed projects, top leads, unread replies, editor hiring, or
                  request scripts, proposals, and outreach copy. Every answer is grounded strictly
                  in your real Motionexa OS records.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7B8494]">
                  Suggested for this screen
                </p>
                <div className="space-y-2">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => handleSend(prompt)}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.08] hover:border-white/[0.16] text-xs text-[#E5E8EE] transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            turns.map((turn) => (
              <div
                key={turn.id}
                className={`space-y-2 ${turn.role === 'user' ? 'pl-8' : 'pr-2'}`}
              >
                <div
                  className={`rounded-xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                    turn.role === 'user'
                      ? 'bg-[#F4F5F7] text-[#090A0C] font-medium ml-auto'
                      : 'bg-[#13161B] border border-white/[0.08] text-[#E5E8EE]'
                  }`}
                >
                  {turn.content}
                </div>

                {turn.role === 'assistant' && (
                  <div className="space-y-2.5 pl-1">
                    {/* Quick Action Navigation Buttons */}
                    {turn.actions && turn.actions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {turn.actions.map((act) => (
                          <button
                            key={`${turn.id}_${act.label}`}
                            type="button"
                            onClick={() => {
                              onSelectTab(act.targetTab as OsTab);
                              onClose();
                            }}
                            title={act.note}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#13161B] hover:bg-[#1B1F27] border border-white/[0.12] rounded-lg text-[11px] font-medium text-[#F4F5F7] cursor-pointer"
                          >
                            {act.label}
                            <ArrowUpRight className="w-3 h-3 text-[#A1A8B6]" />
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Copy / Queue Draft Utility Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7B8494]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopy(turn)}
                          className="inline-flex items-center gap-1 hover:text-[#F4F5F7] cursor-pointer"
                        >
                          {copiedId === turn.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy
                            </>
                          )}
                        </button>
                        {profile.role === 'ceo' && (
                          <button
                            type="button"
                            onClick={() => handleSendToOutreachQueue(turn)}
                            className="inline-flex items-center gap-1 hover:text-[#F4F5F7] cursor-pointer"
                          >
                            {queuedDraftId === turn.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span className="text-emerald-400">Saved to Outreach Queue</span>
                              </>
                            ) : (
                              <>
                                <MailPlus className="w-3 h-3" />
                                Save to Outreach Queue
                              </>
                            )}
                          </button>
                        )}
                      </div>
                      {turn.meta && <span className="font-mono text-[10px]">{turn.meta}</span>}
                    </div>

                    {/* Follow-Up Prompt Chips */}
                    {turn.followUps && turn.followUps.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {turn.followUps.map((fq) => (
                          <button
                            key={`${turn.id}_fq_${fq}`}
                            type="button"
                            onClick={() => handleSend(fq)}
                            className="px-2.5 py-1 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.08] rounded-md text-[11px] text-[#A1A8B6] hover:text-[#F4F5F7] text-left cursor-pointer"
                          >
                            {fq}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-[#A1A8B6] px-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Analyzing live Motionexa OS workspace...
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="p-4 border-t border-white/[0.08] bg-[#090A0C]"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ask Motionexa AI anything about your agency..."
              className="flex-1 px-3.5 py-2.5 bg-[#13161B] border border-white/[0.12] focus:border-white/30 rounded-xl text-xs text-[#F4F5F7] placeholder:text-[#5E6675] resize-none outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="h-10 w-10 rounded-xl bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-40 text-[#090A0C] flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
          <p className="text-[10px] text-[#5E6675] mt-2">
            Press Enter to send · Shift+Enter for new line · Powered by server-side Gemini Free Tier
          </p>
        </form>
      </aside>
    </div>
  );
}
