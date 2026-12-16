import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calculator,
  CalendarClock,
  Check,
  Clapperboard,
  Copy,
  Download,
  Loader2,
  MailPlus,
  Sparkles,
} from 'lucide-react';
import { generateCreativeBriefApi, type CreativeBriefResult } from '../../lib/assistantApi';
import { createOutreachMessage } from '../../lib/firestoreService';
import { PRIMARY_AGENCY_EMAIL } from '../../lib/gmailOAuthClient';
import {
  formatCurrency,
  type ClientRecord,
  type CurrencyCode,
  type LeadRecord,
  type OsTab,
  type OutreachMessageRecord,
  type ProjectRecord,
  type UserProfile,
} from '../../types/os';

type StudioSubTab = 'creative_brief' | 'pricing_quote' | 'deadline_radar' | 'data_export';

interface StudioToolsViewProps {
  profile: UserProfile;
  currency: CurrencyCode;
  leads: LeadRecord[];
  clients: ClientRecord[];
  projects: ProjectRecord[];
  outreachMessages: OutreachMessageRecord[];
  onSelectTab: (tab: OsTab) => void;
}

const SERVICE_PRESETS: Record<string, { label: string; unitPriceUsd: number; editorSharePct: number }> = {
  short_form: { label: 'Short-Form Reels / TikTok (30–60s)', unitPriceUsd: 75, editorSharePct: 35 },
  youtube_long: { label: 'YouTube Long-Form (10–20 min)', unitPriceUsd: 260, editorSharePct: 40 },
  podcast_pack: { label: 'Podcast Episode + 5 Clips', unitPriceUsd: 320, editorSharePct: 38 },
  graphic_pack: { label: 'Thumbnail & Graphic Design Pack', unitPriceUsd: 45, editorSharePct: 35 },
  full_retainer: { label: 'Full Monthly Content Retainer (Unit)', unitPriceUsd: 180, editorSharePct: 35 },
};

function escapeCsvCell(raw: unknown): string {
  const str = String(raw ?? '');
  // Prevent CSV formula injection in spreadsheet apps
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<unknown>>): void {
  const csv = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function StudioToolsView({
  profile,
  currency,
  leads,
  clients,
  projects,
  outreachMessages,
  onSelectTab,
}: StudioToolsViewProps) {
  const isCeo = profile.role === 'ceo';
  const [subTab, setSubTab] = useState<StudioSubTab>('creative_brief');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // --- 1. AI Creative Brief Studio state ---
  const [briefBrand, setBriefBrand] = useState('');
  const [briefFormat, setBriefFormat] = useState<
    'short_form_reel' | 'youtube_long_form' | 'podcast_repurpose' | 'paid_ad_creative' | 'thumbnail_concepts'
  >('short_form_reel');
  const [briefTopic, setBriefTopic] = useState('');
  const [briefAudience, setBriefAudience] = useState('');
  const [briefTone, setBriefTone] = useState('Sharp editorial pacing, subtle motion typography, clean captions');
  const [briefCta, setBriefCta] = useState('');
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefResult, setBriefResult] = useState<CreativeBriefResult | null>(null);
  const [copiedBrief, setCopiedBrief] = useState(false);

  // --- 2. Pricing & Margin Calculator state ---
  const [presetKey, setPresetKey] = useState<string>('short_form');
  const [deliverableCount, setDeliverableCount] = useState<number>(12);
  const [unitPrice, setUnitPrice] = useState<number>(75);
  const [complexityMultiplier, setComplexityMultiplier] = useState<number>(1.0);
  const [rushTurnaround, setRushTurnaround] = useState<boolean>(false);
  const [editorSharePct, setEditorSharePct] = useState<number>(35);
  const [quoteRecipientId, setQuoteRecipientId] = useState<string>('');
  const [queuingQuote, setQueuingQuote] = useState(false);

  const pricing = useMemo(() => {
    const qty = Math.max(1, Number(deliverableCount) || 1);
    const base = Math.max(0, Number(unitPrice) || 0) * qty * complexityMultiplier;
    const rushFee = rushTurnaround ? base * 0.25 : 0;
    const clientTotal = Math.round(base + rushFee);
    const editorPayout = Math.round((clientTotal * Math.min(80, Math.max(10, editorSharePct))) / 100);
    const netProfit = clientTotal - editorPayout;
    const marginPct = clientTotal > 0 ? Math.round((netProfit / clientTotal) * 100) : 0;
    return { qty, rushFee: Math.round(rushFee), clientTotal, editorPayout, netProfit, marginPct };
  }, [deliverableCount, unitPrice, complexityMultiplier, rushTurnaround, editorSharePct]);

  // --- 3. Unified Deadline & Follow-Up Radar ---
  const radarItems = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const inSevenDays = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    type RadarItem = {
      id: string;
      date: string;
      bucket: 'overdue' | 'week' | 'upcoming';
      category: 'Project Deadline' | 'Lead Follow-Up' | 'Outreach Follow-Up';
      title: string;
      subtitle: string;
      targetTab: OsTab;
    };

    const items: RadarItem[] = [];

    for (const p of projects) {
      if (!p.deadline || ['COMPLETED', 'CANCELLED'].includes(p.status)) continue;
      const date = p.deadline.slice(0, 10);
      items.push({
        id: `p_${p.id}`,
        date,
        bucket: date < today ? 'overdue' : date <= inSevenDays ? 'week' : 'upcoming',
        category: 'Project Deadline',
        title: `${p.projectCode} — ${p.title}`,
        subtitle: `${p.clientName} · ${p.status} · Payment: ${p.paymentStatus}`,
        targetTab: 'projects',
      });
    }

    if (isCeo) {
      for (const l of leads) {
        if (!l.nextFollowUpDate || l.unsubscribed || l.outreachStatus === 'CONVERTED') continue;
        const date = l.nextFollowUpDate.slice(0, 10);
        items.push({
          id: `l_${l.id}`,
          date,
          bucket: date < today ? 'overdue' : date <= inSevenDays ? 'week' : 'upcoming',
          category: 'Lead Follow-Up',
          title: l.brandName,
          subtitle: `${l.outreachStatus} · Score ${l.leadScore} · ${l.businessEmail || l.industry}`,
          targetTab: 'leads',
        });
      }

      for (const m of outreachMessages) {
        if (!m.followUpDueDate) continue;
        const date = m.followUpDueDate.slice(0, 10);
        items.push({
          id: `m_${m.id}`,
          date,
          bucket: date < today ? 'overdue' : date <= inSevenDays ? 'week' : 'upcoming',
          category: 'Outreach Follow-Up',
          title: m.subject || m.recipientName || m.toAddress,
          subtitle: `${m.channel.toUpperCase()} · ${m.toAddress}`,
          targetTab: 'outreach',
        });
      }
    }

    return items.sort((a, b) => a.date.localeCompare(b.date));
  }, [projects, leads, outreachMessages, isCeo]);

  const handleGenerateBrief = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!briefBrand.trim() || !briefTopic.trim()) return;
    setBriefLoading(true);
    setNotice(null);
    try {
      const result = await generateCreativeBriefApi({
        brandOrClient: briefBrand.trim(),
        format: briefFormat,
        topic: briefTopic.trim(),
        targetAudience: briefAudience.trim(),
        toneAndStyle: briefTone.trim(),
        callToAction: briefCta.trim() || undefined,
      });
      setBriefResult(result);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate creative brief.',
      });
    } finally {
      setBriefLoading(false);
    }
  };

  const handleCopyBrief = async () => {
    if (!briefResult) return;
    const text = [
      `MOTIONEXA CREATIVE BRIEF: ${briefResult.title}`,
      '',
      'OPENING HOOKS (0–3s):',
      ...briefResult.hooks.map((h, i) => `${i + 1}. ${h}`),
      '',
      'PACING & STRUCTURE:',
      ...briefResult.pacingAndStructure.map((s, i) => `${i + 1}. ${s}`),
      '',
      'EDITOR DIRECTION:',
      briefResult.editorDirection,
      '',
      'VISUAL & AUDIO NOTES:',
      briefResult.visualAndAudioNotes,
      '',
      'QC DELIVERABLE CHECKLIST:',
      ...briefResult.deliverableChecklist.map((c) => `- [ ] ${c}`),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleQueueProposalToOutreach = async () => {
    if (!isCeo) return;
    setQueuingQuote(true);
    setNotice(null);
    try {
      const [type, id] = quoteRecipientId.split(':');
      const lead = type === 'lead' ? leads.find((l) => l.id === id) : undefined;
      const client = type === 'client' ? clients.find((c) => c.id === id) : undefined;
      const toAddress = lead?.businessEmail || client?.email || 'client@company.com';
      const recipientName =
        lead?.contactName || lead?.brandName || client?.clientName || client?.company || 'Partner';
      const preset = SERVICE_PRESETS[presetKey];

      const body = [
        `Hi ${recipientName},`,
        '',
        `Here is our proposed production package from Motionexa Agency:`,
        '',
        `- Deliverable Scope: ${pricing.qty}x ${preset.label}`,
        `- Turnaround Tier: ${rushTurnaround ? 'Priority 24–48h Rush Delivery' : 'Standard Studio Turnaround'}`,
        `- Total Investment: ${formatCurrency(pricing.clientTotal, currency)}`,
        `- Included: Dedicated editor, brand-matched motion & captions, and structured revision rounds.`,
        '',
        `Reply to this email if you'd like us to lock in your production calendar this week.`,
        '',
        `Best regards,`,
        `Motionexa Agency`,
      ].join('\n');

      await createOutreachMessage(
        {
          channel: 'email',
          direction: 'outbound',
          status: 'pending_approval',
          fromAddress: PRIMARY_AGENCY_EMAIL,
          toAddress,
          recipientName,
          subject: `Production Proposal — ${pricing.qty}x ${preset.label} | Motionexa`,
          body,
          linkedEntityType: lead ? 'lead' : client ? 'client' : 'none',
          linkedEntityId: lead?.id || client?.id || '',
          linkedEntityLabel: lead?.brandName || client?.company || '',
          approvalStatus: 'pending',
          approvedByUid: 'none',
          aiGenerated: false,
        },
        profile
      );

      setNotice({
        type: 'success',
        text: `Proposal saved to Outreach Inbox Approval Queue for ${recipientName}. Review & confirm before sending.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save proposal draft.',
      });
    } finally {
      setQueuingQuote(false);
    }
  };

  const tabs: Array<{ id: StudioSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'creative_brief', label: 'AI Creative Brief Studio', icon: Clapperboard },
    ...(isCeo ? [{ id: 'pricing_quote' as const, label: 'Quote & Margin Calculator', icon: Calculator }] : []),
    { id: 'deadline_radar', label: `Deadline Radar (${radarItems.length})`, icon: CalendarClock },
    ...(isCeo ? [{ id: 'data_export' as const, label: 'CSV Exports', icon: Download }] : []),
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F5F7]">
          Agency Studio Tools
        </h1>
        <p className="text-sm text-[#A1A8B6] mt-1">
          Production brief generator, margin-aware quote builder, unified deadline radar, and clean
          CSV exports.
        </p>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
              : 'bg-red-500/10 border-red-500/25 text-red-300'
          }`}
        >
          <span>{notice.text}</span>
          {notice.type === 'success' && isCeo && (
            <button
              type="button"
              onClick={() => onSelectTab('outreach')}
              className="underline font-medium shrink-0 cursor-pointer"
            >
              Open Outreach Inbox
            </button>
          )}
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="border-b border-white/[0.08] overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#F4F5F7] text-[#F4F5F7]'
                    : 'border-transparent text-[#A1A8B6] hover:text-[#F4F5F7]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. AI CREATIVE BRIEF STUDIO */}
      {subTab === 'creative_brief' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleGenerateBrief}
            className="lg:col-span-5 bg-[#13161B] border border-white/[0.08] rounded-xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F4F5F7]">Production Brief Inputs</h2>
              <span className="text-[11px] font-mono text-[#7B8494]">Free-tier Gemini</span>
            </div>

            {clients.length > 0 && (
              <div className="space-y-1">
                <label className="text-xs text-[#A1A8B6]">Prefill from Active Client (Optional)</label>
                <select
                  onChange={(e) => {
                    const cli = clients.find((c) => c.id === e.target.value);
                    if (cli) {
                      setBriefBrand(cli.company || cli.clientName);
                      if (cli.editingRequirements) setBriefTone(cli.editingRequirements.slice(0, 220));
                    }
                  }}
                  defaultValue=""
                  className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                >
                  <option value="">— Select existing client —</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.company || c.clientName} ({c.serviceRequested})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs text-[#A1A8B6]">Client or Brand Name</label>
              <input
                type="text"
                required
                value={briefBrand}
                onChange={(e) => setBriefBrand(e.target.value)}
                placeholder="e.g. Apex Fitness Coaching"
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[#A1A8B6]">Deliverable Format</label>
              <select
                value={briefFormat}
                onChange={(e) =>
                  setBriefFormat(
                    e.target.value as
                      | 'short_form_reel'
                      | 'youtube_long_form'
                      | 'podcast_repurpose'
                      | 'paid_ad_creative'
                      | 'thumbnail_concepts'
                  )
                }
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
              >
                <option value="short_form_reel">Instagram Reel / YouTube Short (30–60s)</option>
                <option value="youtube_long_form">YouTube Long-Form Video (10–20 min)</option>
                <option value="podcast_repurpose">Podcast Episode Repurposing Pack</option>
                <option value="paid_ad_creative">Paid Performance Ad Creative</option>
                <option value="thumbnail_concepts">YouTube Thumbnail Concepts</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[#A1A8B6]">Video Topic / Core Angle</label>
              <textarea
                required
                rows={3}
                value={briefTopic}
                onChange={(e) => setBriefTopic(e.target.value)}
                placeholder="e.g. 3 retention mistakes killing founder YouTube channels under 50k views..."
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[#A1A8B6]">Target Audience</label>
              <input
                type="text"
                value={briefAudience}
                onChange={(e) => setBriefAudience(e.target.value)}
                placeholder="e.g. SaaS founders, coaches, B2B creators"
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[#A1A8B6]">Editing Style &amp; Visual Tone</label>
              <input
                type="text"
                value={briefTone}
                onChange={(e) => setBriefTone(e.target.value)}
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[#A1A8B6]">Call to Action (Optional)</label>
              <input
                type="text"
                value={briefCta}
                onChange={(e) => setBriefCta(e.target.value)}
                placeholder="e.g. Comment 'EDIT' for our breakdown"
                className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
              />
            </div>

            <button
              type="submit"
              disabled={briefLoading}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
            >
              {briefLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {briefLoading ? 'Generating Creative Brief...' : 'Generate Editor Brief & Hooks'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#13161B] border border-white/[0.08] rounded-xl p-6">
            {!briefResult ? (
              <div className="h-full min-h-[360px] flex flex-col items-center justify-center text-center space-y-2">
                <Clapperboard className="w-8 h-8 text-[#5E6675]" />
                <p className="text-sm font-semibold text-[#F4F5F7]">Editor-Ready Production Brief</p>
                <p className="text-xs text-[#7B8494] max-w-sm">
                  Generate 5 opening hooks, beat-by-beat pacing, B-roll/audio direction, and a QC
                  checklist ready to paste directly into your project brief.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/[0.08]">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#F4F5F7]">
                      {briefResult.title}
                    </h2>
                    <p className="text-[11px] font-mono text-[#7B8494] mt-0.5">
                      {briefResult.modelUsed} · {briefResult.totalTokens} tokens
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyBrief}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0E1014] hover:bg-[#1B1F27] border border-white/[0.12] rounded-lg text-xs text-[#F4F5F7] cursor-pointer"
                  >
                    {copiedBrief ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        Copied Brief
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Full Brief
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#7B8494]">
                    Opening Hooks (First 3 Seconds)
                  </h3>
                  <ol className="space-y-1.5">
                    {briefResult.hooks.map((hook, i) => (
                      <li
                        key={i}
                        className="px-3.5 py-2 bg-[#0E1014] border border-white/[0.06] rounded-lg text-xs text-[#F4F5F7]"
                      >
                        <span className="font-mono text-[#7B8494] mr-2">0{i + 1}.</span>
                        {hook}
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#7B8494]">
                    Pacing &amp; Beat Structure
                  </h3>
                  <ul className="space-y-1.5">
                    {briefResult.pacingAndStructure.map((step, i) => (
                      <li key={i} className="text-xs text-[#C8CDD8] flex items-start gap-2">
                        <span className="font-mono text-[#7B8494] shrink-0">{i + 1}.</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 bg-[#0E1014] border border-white/[0.08] rounded-xl space-y-1.5">
                    <h3 className="text-xs font-semibold text-[#F4F5F7]">Editor Direction</h3>
                    <p className="text-xs text-[#A1A8B6] leading-relaxed">
                      {briefResult.editorDirection}
                    </p>
                  </div>
                  <div className="p-4 bg-[#0E1014] border border-white/[0.08] rounded-xl space-y-1.5">
                    <h3 className="text-xs font-semibold text-[#F4F5F7]">Visual &amp; Audio Notes</h3>
                    <p className="text-xs text-[#A1A8B6] leading-relaxed">
                      {briefResult.visualAndAudioNotes}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#7B8494]">
                    Pre-Delivery QC Checklist
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {briefResult.deliverableChecklist.map((item, i) => (
                      <div
                        key={i}
                        className="px-3 py-2 bg-[#0E1014] border border-white/[0.06] rounded-lg text-xs text-[#E5E8EE]"
                      >
                        • {item}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. QUOTE & MARGIN CALCULATOR (CEO ONLY) */}
      {subTab === 'pricing_quote' && isCeo && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-[#13161B] border border-white/[0.08] rounded-xl p-6 space-y-5">
            <h2 className="text-sm font-semibold text-[#F4F5F7]">Package Scope &amp; Economics</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs text-[#A1A8B6]">Service Preset</label>
                <select
                  value={presetKey}
                  onChange={(e) => {
                    const key = e.target.value;
                    setPresetKey(key);
                    const p = SERVICE_PRESETS[key];
                    if (p) {
                      setUnitPrice(p.unitPriceUsd);
                      setEditorSharePct(p.editorSharePct);
                    }
                  }}
                  className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                >
                  {Object.entries(SERVICE_PRESETS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[#A1A8B6]">Complexity Tier</label>
                <select
                  value={complexityMultiplier}
                  onChange={(e) => setComplexityMultiplier(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                >
                  <option value={1.0}>Standard Clean Cut (1.0x)</option>
                  <option value={1.3}>Motion Graphics &amp; Retention FX (1.3x)</option>
                  <option value={1.65}>Documentary / High-Craft 3D (1.65x)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[#A1A8B6]">Quantity (Videos / Assets)</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={deliverableCount}
                  onChange={(e) => setDeliverableCount(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[#A1A8B6]">Base Rate per Unit ({currency})</label>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7] font-mono"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-[#A1A8B6]">Editor Payout Share</span>
                <span className="font-mono text-[#F4F5F7]">{editorSharePct}%</span>
              </div>
              <input
                type="range"
                min={15}
                max={70}
                value={editorSharePct}
                onChange={(e) => setEditorSharePct(Number(e.target.value))}
                className="w-full accent-[#F4F5F7]"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs text-[#E5E8EE] cursor-pointer">
              <input
                type="checkbox"
                checked={rushTurnaround}
                onChange={(e) => setRushTurnaround(e.target.checked)}
                className="rounded border-white/20"
              />
              Add Priority 24–48h Rush Turnaround (+25%)
            </label>
          </div>

          <div className="lg:col-span-5 bg-[#13161B] border border-white/[0.08] rounded-xl p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-[#F4F5F7]">Live Financial Breakdown</h2>
              <div className="space-y-3 text-xs">
                <div className="flex justify-between py-2 border-b border-white/[0.06]">
                  <span className="text-[#A1A8B6]">Client Quote Total</span>
                  <span className="font-mono text-lg font-bold text-[#F4F5F7]">
                    {formatCurrency(pricing.clientTotal, currency)}
                  </span>
                </div>
                {rushTurnaround && (
                  <div className="flex justify-between text-[#A1A8B6]">
                    <span>Includes Rush Fee (+25%)</span>
                    <span className="font-mono">{formatCurrency(pricing.rushFee, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#A1A8B6]">
                  <span>Estimated Editor Payout ({editorSharePct}%)</span>
                  <span className="font-mono">{formatCurrency(pricing.editorPayout, currency)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-white/[0.06]">
                  <span className="text-[#E5E8EE] font-medium">Projected Agency Net Profit</span>
                  <span className="font-mono font-semibold text-emerald-400">
                    {formatCurrency(pricing.netProfit, currency)} ({pricing.marginPct}% margin)
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-white/[0.08]">
              <div className="space-y-1">
                <label className="text-xs text-[#A1A8B6]">Queue Proposal Email for Lead / Client</label>
                <select
                  value={quoteRecipientId}
                  onChange={(e) => setQuoteRecipientId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0E1014] border border-white/[0.10] rounded-lg text-xs text-[#F4F5F7]"
                >
                  <option value="">— Generic recipient (edit in Outreach Queue) —</option>
                  <optgroup label="Leads CRM">
                    {leads.map((l) => (
                      <option key={l.id} value={`lead:${l.id}`}>
                        Lead: {l.brandName} ({l.businessEmail || 'no email'})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Clients">
                    {clients.map((c) => (
                      <option key={c.id} value={`client:${c.id}`}>
                        Client: {c.company || c.clientName} ({c.email})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <button
                type="button"
                onClick={handleQueueProposalToOutreach}
                disabled={queuingQuote}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
              >
                <MailPlus className="w-4 h-4" />
                {queuingQuote ? 'Queuing Proposal...' : 'Queue Proposal in Outreach Inbox'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. DEADLINE & FOLLOW-UP RADAR */}
      {subTab === 'deadline_radar' && (
        <div className="space-y-6">
          {(['overdue', 'week', 'upcoming'] as const).map((bucket) => {
            const group = radarItems.filter((i) => i.bucket === bucket);
            const title =
              bucket === 'overdue'
                ? 'Overdue Attention Required'
                : bucket === 'week'
                ? 'Due Within Next 7 Days'
                : 'Upcoming Schedule';
            const badgeColor =
              bucket === 'overdue'
                ? 'text-red-400'
                : bucket === 'week'
                ? 'text-amber-300'
                : 'text-[#A1A8B6]';

            return (
              <div
                key={bucket}
                className="bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden"
              >
                <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
                  <h2 className={`text-xs font-semibold uppercase tracking-wider ${badgeColor}`}>
                    {title}
                  </h2>
                  <span className="font-mono text-xs text-[#7B8494]">{group.length}</span>
                </div>
                {group.length === 0 ? (
                  <p className="px-5 py-6 text-xs text-[#7B8494]">No items in this window.</p>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {group.map((item) => (
                      <div
                        key={item.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`font-mono text-xs ${badgeColor}`}>{item.date}</span>
                            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border border-white/[0.10] text-[#A1A8B6]">
                              {item.category}
                            </span>
                            <span className="text-xs font-semibold text-[#F4F5F7] truncate">
                              {item.title}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#7B8494] mt-0.5 truncate">
                            {item.subtitle}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectTab(item.targetTab)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0E1014] hover:bg-[#1B1F27] border border-white/[0.10] rounded-lg text-xs text-[#E5E8EE] shrink-0 cursor-pointer"
                        >
                          Open
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 4. CSV DATA EXPORTS (CEO ONLY) */}
      {subTab === 'data_export' && isCeo && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[#F4F5F7]">Leads CRM Export</h2>
              <p className="text-xs text-[#A1A8B6]">
                Export all {leads.length} CRM leads with scores, stages, emails, Instagram URLs, and
                follow-up dates.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadCsvFile(
                  `motionexa-leads-${new Date().toISOString().slice(0, 10)}.csv`,
                  [
                    'Brand Name',
                    'Industry',
                    'Contact Name',
                    'Business Email',
                    'Instagram URL',
                    'Lead Score',
                    'Stage',
                    'Unsubscribed',
                    'Next Follow-Up',
                  ],
                  leads.map((l) => [
                    l.brandName,
                    l.industry,
                    l.contactName,
                    l.businessEmail,
                    l.instagramUrl,
                    l.leadScore,
                    l.outreachStatus,
                    l.unsubscribed ? 'Yes' : 'No',
                    l.nextFollowUpDate,
                  ])
                )
              }
              className="inline-flex items-center justify-center gap-2 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Leads CSV
            </button>
          </div>

          <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[#F4F5F7]">Clients Directory Export</h2>
              <p className="text-xs text-[#A1A8B6]">
                Export all {clients.length} client records with services, agreed pricing, deadlines,
                and status.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadCsvFile(
                  `motionexa-clients-${new Date().toISOString().slice(0, 10)}.csv`,
                  [
                    'Company',
                    'Client Name',
                    'Email',
                    'Service',
                    'Videos',
                    'Agreed Price',
                    'Deadline',
                    'Status',
                  ],
                  clients.map((c) => [
                    c.company,
                    c.clientName,
                    c.email,
                    c.serviceRequested,
                    c.numberOfVideos,
                    c.agreedPrice,
                    c.deadline,
                    c.status,
                  ])
                )
              }
              className="inline-flex items-center justify-center gap-2 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Clients CSV
            </button>
          </div>

          <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[#F4F5F7]">Projects &amp; Finance Export</h2>
              <p className="text-xs text-[#A1A8B6]">
                Export all {projects.length} projects with revenue, editor payouts, payment status,
                and delivery deadlines.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadCsvFile(
                  `motionexa-projects-${new Date().toISOString().slice(0, 10)}.csv`,
                  [
                    'Project Code',
                    'Title',
                    'Client',
                    'Service',
                    'Status',
                    'Payment Status',
                    'Agreed Price',
                    'Editor Payout',
                    'Deadline',
                  ],
                  projects.map((p) => [
                    p.projectCode,
                    p.title,
                    p.clientName,
                    p.serviceType,
                    p.status,
                    p.paymentStatus,
                    p.agreedPrice,
                    p.editorPayout,
                    p.deadline,
                  ])
                )
              }
              className="inline-flex items-center justify-center gap-2 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Projects CSV
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
