import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  FolderKanban,
  Mail,
  Search,
  Sparkles,
  Target,
  UserSearch,
  X,
} from 'lucide-react';
import type {
  ClientRecord,
  EditorCandidateRecord,
  LeadRecord,
  OsTab,
  OutreachMessageRecord,
  ProjectRecord,
  UserProfile,
} from '../../types/os';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  navItems: Array<{ id: OsTab; label: string }>;
  leads: LeadRecord[];
  clients: ClientRecord[];
  projects: ProjectRecord[];
  outreachMessages: OutreachMessageRecord[];
  editorCandidates: EditorCandidateRecord[];
  onSelectTab: (tab: OsTab) => void;
  onAskAi: (prompt: string) => void;
}

interface PaletteResult {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export function CommandPaletteModal({
  open,
  onClose,
  profile,
  navItems,
  leads,
  clients,
  projects,
  outreachMessages,
  editorCandidates,
  onSelectTab,
  onAskAi,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const results = useMemo<PaletteResult[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteResult[] = [];

    if (q) {
      list.push({
        id: 'ask_ai_direct',
        group: 'AI Assistant',
        title: `Ask Motionexa AI: "${query.trim()}"`,
        subtitle: 'Analyze live workspace data or draft content immediately',
        icon: Sparkles,
        onSelect: () => {
          onAskAi(query.trim());
          onClose();
        },
      });
    }

    for (const nav of navItems) {
      if (!q || nav.label.toLowerCase().includes(q) || nav.id.includes(q)) {
        list.push({
          id: `nav_${nav.id}`,
          group: 'Navigate',
          title: nav.label,
          subtitle: `Jump to ${nav.label}`,
          icon: ArrowRight,
          onSelect: () => {
            onSelectTab(nav.id);
            onClose();
          },
        });
      }
    }

    if (q) {
      if (profile.role === 'ceo') {
        for (const lead of leads) {
          if (
            [lead.brandName, lead.contactName, lead.businessEmail, lead.industry]
              .join(' ')
              .toLowerCase()
              .includes(q)
          ) {
            list.push({
              id: `lead_${lead.id}`,
              group: 'Leads CRM',
              title: lead.brandName,
              subtitle: `${lead.outreachStatus} · Score ${lead.leadScore} · ${lead.businessEmail || lead.industry}`,
              icon: Target,
              onSelect: () => {
                onSelectTab('leads');
                onClose();
              },
            });
          }
        }

        for (const msg of outreachMessages) {
          if (
            [msg.recipientName, msg.toAddress, msg.subject, msg.body]
              .join(' ')
              .toLowerCase()
              .includes(q)
          ) {
            list.push({
              id: `msg_${msg.id}`,
              group: 'Outreach Inbox',
              title: msg.subject || msg.recipientName || msg.toAddress,
              subtitle: `${msg.channel.toUpperCase()} · ${msg.status} · ${msg.toAddress}`,
              icon: Mail,
              onSelect: () => {
                onSelectTab('outreach');
                onClose();
              },
            });
          }
        }

        for (const cand of editorCandidates) {
          if (
            [cand.fullName, cand.verifiedSkills, cand.editingStyles]
              .join(' ')
              .toLowerCase()
              .includes(q)
          ) {
            list.push({
              id: `cand_${cand.id}`,
              group: 'Editor Recruitment',
              title: cand.fullName,
              subtitle: `${cand.researchStatus} · Score ${cand.score} · ${cand.verifiedSkills.slice(0, 50)}`,
              icon: UserSearch,
              onSelect: () => {
                onSelectTab('editor_recruitment');
                onClose();
              },
            });
          }
        }
      }

      if (profile.role === 'ceo' || profile.role === 'client') {
        for (const cli of clients) {
          if (
            [cli.company, cli.clientName, cli.email, cli.serviceRequested]
              .join(' ')
              .toLowerCase()
              .includes(q)
          ) {
            list.push({
              id: `cli_${cli.id}`,
              group: 'Clients',
              title: cli.company || cli.clientName,
              subtitle: `${cli.serviceRequested} · ${cli.status}`,
              icon: Briefcase,
              onSelect: () => {
                onSelectTab(profile.role === 'ceo' ? 'clients' : 'projects');
                onClose();
              },
            });
          }
        }
      }

      for (const proj of projects) {
        if (
          [proj.projectCode, proj.title, proj.clientName, proj.status]
            .join(' ')
            .toLowerCase()
            .includes(q)
        ) {
          list.push({
            id: `proj_${proj.id}`,
            group: 'Projects',
            title: `${proj.projectCode} — ${proj.title}`,
            subtitle: `${proj.clientName} · ${proj.status} · Due ${proj.deadline || 'TBD'}`,
            icon: FolderKanban,
            onSelect: () => {
              onSelectTab('projects');
              onClose();
            },
          });
        }
      }
    }

    return list.slice(0, 14);
  }, [
    query,
    navItems,
    profile.role,
    leads,
    clients,
    projects,
    outreachMessages,
    editorCandidates,
    onSelectTab,
    onAskAi,
    onClose,
  ]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/75"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#13161B] border border-white/[0.14] rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center gap-3">
          <Search className="w-4 h-4 text-[#7B8494] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && results[0]) {
                e.preventDefault();
                results[0].onSelect();
              }
            }}
            placeholder="Search leads, clients, projects, inbox — or type a question for AI..."
            className="flex-1 bg-transparent text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#7B8494] hover:text-[#F4F5F7] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-white/[0.06]">
          {results.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#7B8494]">
              No matching records found.
            </div>
          ) : (
            results.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onSelect}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#1B1F27] text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 text-[#A1A8B6] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#F4F5F7] truncate">{item.title}</p>
                      <p className="text-[11px] text-[#7B8494] truncate">{item.subtitle}</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#7B8494] shrink-0">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-white/[0.08] bg-[#0E1014] flex items-center justify-between text-[11px] text-[#7B8494]">
          <span>Press Enter to select top result · Esc to close</span>
          <span className="font-mono">Ctrl / ⌘ + K</span>
        </div>
      </div>
    </div>
  );
}
