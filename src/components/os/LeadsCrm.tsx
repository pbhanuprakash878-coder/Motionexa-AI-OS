import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Instagram,
  Mail,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  createClient,
  createLead,
  deleteLead,
  updateLead,
  type LeadInput,
} from '../../lib/firestoreService';
import type { AutomationDashboardPayload } from '../../lib/automationApi';
import {
  LEAD_STAGES,
  type AutomationModuleKey,
  type LeadRecord,
  type LeadStage,
  type OutreachChannel,
  type UserProfile,
} from '../../types/os';
import { AutomationControlBar } from './AutomationControlBar';

interface LeadsCrmProps {
  profile: UserProfile;
  leads: LeadRecord[];
  onJumpToClients: () => void;
  automationDashboard: AutomationDashboardPayload | null;
  busyAutomationModule: AutomationModuleKey | 'ALL' | null;
  onStartAutomation: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onStopAutomation: (moduleKey: AutomationModuleKey) => Promise<{ ok: boolean; message: string }>;
  onOpenAutomationCenter: () => void;
}

const EMPTY_LEAD: LeadInput = {
  brandName: '',
  website: '',
  instagramUrl: '',
  businessEmail: '',
  industry: '',
  contactName: '',
  leadScore: 50,
  researchNotes: '',
  outreachStatus: 'NEW',
  outreachChannel: 'email',
  draftEmailSubject: '',
  draftEmailBody: '',
  draftInstagramDm: '',
  unsubscribed: false,
  lastContactDate: '',
  nextFollowUpDate: '',
};

export function LeadsCrm({
  profile,
  leads,
  onJumpToClients,
  automationDashboard,
  busyAutomationModule,
  onStartAutomation,
  onStopAutomation,
  onOpenAutomationCenter,
}: LeadsCrmProps) {
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<LeadStage | 'ALL'>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);
  const [form, setForm] = useState<LeadInput>(EMPTY_LEAD);
  const [activeDrawerTab, setActiveDrawerTab] = useState<'profile' | 'email' | 'instagram'>('profile');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (stageFilter !== 'ALL' && lead.outreachStatus !== stageFilter) return false;
      if (!q) return true;
      return (
        lead.brandName.toLowerCase().includes(q) ||
        lead.contactName.toLowerCase().includes(q) ||
        lead.industry.toLowerCase().includes(q) ||
        lead.businessEmail.toLowerCase().includes(q)
      );
    });
  }, [leads, search, stageFilter]);

  const duplicateEmailMatch = useMemo(() => {
    const email = form.businessEmail.trim().toLowerCase();
    if (!email) return null;
    return leads.find(
      (l) => l.businessEmail.trim().toLowerCase() === email && l.id !== editingLead?.id
    );
  }, [form.businessEmail, leads, editingLead]);

  const openNewLead = () => {
    setEditingLead(null);
    setForm(EMPTY_LEAD);
    setActiveDrawerTab('profile');
    setError(null);
    setModalOpen(true);
  };

  const openEditLead = (lead: LeadRecord, tab: 'profile' | 'email' | 'instagram' = 'profile') => {
    setEditingLead(lead);
    setForm({
      brandName: lead.brandName,
      website: lead.website,
      instagramUrl: lead.instagramUrl,
      businessEmail: lead.businessEmail,
      industry: lead.industry,
      contactName: lead.contactName,
      leadScore: lead.leadScore,
      researchNotes: lead.researchNotes,
      outreachStatus: lead.outreachStatus,
      outreachChannel: lead.outreachChannel,
      draftEmailSubject: lead.draftEmailSubject,
      draftEmailBody: lead.draftEmailBody,
      draftInstagramDm: lead.draftInstagramDm,
      unsubscribed: lead.unsubscribed,
      lastContactDate: lead.lastContactDate,
      nextFollowUpDate: lead.nextFollowUpDate,
    });
    setActiveDrawerTab(tab);
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.brandName.trim()) {
      setError('Brand name is required.');
      return;
    }
    if (form.businessEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.businessEmail.trim())) {
      setError('Business email format is invalid.');
      return;
    }

    setSaving(true);
    try {
      if (editingLead) {
        await updateLead(editingLead.id, form, profile);
        setNotice(`Updated lead "${form.brandName}".`);
      } else {
        await createLead(form, profile);
        setNotice(`Added "${form.brandName}" to Leads CRM.`);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save lead.');
    } finally {
      setSaving(false);
    }
  };

  const handleStageQuickChange = async (lead: LeadRecord, nextStage: LeadStage) => {
    try {
      await updateLead(lead.id, { brandName: lead.brandName, outreachStatus: nextStage }, profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update stage.');
    }
  };

  const handleConvertToClient = async (lead: LeadRecord) => {
    setError(null);
    try {
      await createClient(
        {
          ownerUid: 'unassigned',
          clientName: lead.contactName || lead.brandName,
          email: lead.businessEmail || 'pending@client.com',
          company: lead.brandName,
          serviceRequested: 'Short-Form Content',
          numberOfVideos: 4,
          videoDuration: '30-60s',
          editingRequirements: lead.researchNotes || 'Converted from Leads CRM',
          referenceLinks: lead.instagramUrl || lead.website || '',
          deadline: '',
          agreedPrice: 0,
          revisionLimit: 2,
          status: 'onboarding',
        },
        profile
      );
      await updateLead(lead.id, { brandName: lead.brandName, outreachStatus: 'CONVERTED' }, profile);
      setNotice(`Converted "${lead.brandName}" into an onboarding Client.`);
      onJumpToClients();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to convert lead.');
    }
  };

  const handleDelete = async (lead: LeadRecord) => {
    try {
      await deleteLead(lead.id, lead.brandName, profile);
      setNotice(`Removed "${lead.brandName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete lead.');
    }
  };

  const gmailConnected = Boolean(automationDashboard?.integrations.gmailConnected);
  const gmailStatusLabel = automationDashboard?.integrations.gmailStatus || 'NOT_CONNECTED';
  const igConnected = Boolean(automationDashboard?.integrations.instagramConnected);
  const igStatusLabel = automationDashboard?.integrations.instagramStatus || 'NOT_CONNECTED';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
            Leads CRM &amp; Outreach Queue
          </h1>
          <p className="mt-1 text-sm text-[#A1A8B6]">
            Track prospects across all 10 sales stages, score brand fit, and manage automated or CEO-approved Email &amp; Instagram outreach.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewLead}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Prospect
        </button>
      </div>

      {/* Prominent AUTOMATE LEADS / STOP AUTOMATION Control Bar */}
      <AutomationControlBar
        moduleKey="leads"
        automationDashboard={automationDashboard}
        busyModule={busyAutomationModule === 'ALL' ? 'leads' : busyAutomationModule}
        onStartModule={onStartAutomation}
        onStopModule={onStopAutomation}
        onOpenAutomationCenter={onOpenAutomationCenter}
      />

      {/* Live Official Integration Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Mail className="w-4 h-4 text-[#E5E8EE] mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium text-[#F4F5F7]">
                Official Gmail API ({automationDashboard?.integrations.gmailEmail || 'contact.motionexa@gmail.com'})
              </p>
              <p className="text-xs text-[#A1A8B6] mt-0.5">
                Status:{' '}
                <span className={gmailConnected ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
                  {gmailStatusLabel}
                </span>{' '}
                · Duplicate protection, suppression checks &amp; reply tracking active.
              </p>
            </div>
          </div>
        </div>
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-4 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Instagram className="w-4 h-4 text-[#E5E8EE] mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium text-[#F4F5F7]">
                Official Meta Instagram API ({automationDashboard?.integrations.instagramHandle || '@motionexa.media'})
              </p>
              <p className="text-xs text-[#A1A8B6] mt-0.5">
                Status:{' '}
                <span className={igConnected ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
                  {igStatusLabel}
                </span>{' '}
                · Permitted official Meta replies only. Unofficial bots are strictly disabled.
              </p>
            </div>
          </div>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 bg-[#13161B] border border-emerald-500/40 rounded-lg text-sm text-emerald-300 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && !modalOpen && (
        <div className="p-3.5 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-sm text-[#F4F5F7]">
          {error}
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#7B8494] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search brand, contact, industry, or email..."
            className="w-full pl-10 pr-4 py-2.5 bg-[#13161B] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
          />
        </div>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value as LeadStage | 'ALL')}
          className="px-3.5 py-2.5 bg-[#13161B] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
        >
          <option value="ALL">All Stages ({leads.length})</option>
          {LEAD_STAGES.map((stage) => (
            <option key={stage} value={stage}>
              {stage} ({leads.filter((l) => l.outreachStatus === stage).length})
            </option>
          ))}
        </select>
      </div>

      <div className="bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden">
        {filteredLeads.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-base font-medium text-[#F4F5F7]">No leads in this view</p>
            <p className="mt-1 text-sm text-[#A1A8B6] max-w-md mx-auto">
              Add prospective brands with their website, Instagram handle, business email, and fit score to start building your outreach pipeline.
            </p>
            <button
              type="button"
              onClick={openNewLead}
              className="mt-5 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-xs rounded-lg cursor-pointer"
            >
              Add First Lead
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-xs text-[#7B8494]">
                  <th className="py-3.5 px-4 font-medium">Brand / Industry</th>
                  <th className="py-3.5 px-4 font-medium">Contact</th>
                  <th className="py-3.5 px-4 font-medium text-right">Score</th>
                  <th className="py-3.5 px-4 font-medium">Stage</th>
                  <th className="py-3.5 px-4 font-medium">Follow-Up</th>
                  <th className="py-3.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07] text-sm">
                {filteredLeads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-[#1B1F27]/60 transition-colors">
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => openEditLead(lead)}
                        className="font-semibold text-[#F4F5F7] hover:text-[#E5E8EE] text-left cursor-pointer"
                      >
                        {lead.brandName}
                      </button>
                      <div className="text-xs text-[#7B8494] mt-0.5 flex items-center gap-2">
                        <span>{lead.industry || 'Uncategorized'}</span>
                        {lead.website && (
                          <>
                            <span>·</span>
                            <a
                              href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-[#A1A8B6] hover:text-[#F4F5F7]"
                            >
                              Site <ArrowUpRight className="w-3 h-3" />
                            </a>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="text-[#F4F5F7] text-xs font-medium">{lead.contactName || '—'}</p>
                      <p className="text-[#7B8494] text-xs mt-0.5">
                        {lead.businessEmail || 'No email'}
                        {lead.unsubscribed && <span className="text-red-300"> · Unsubscribed</span>}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-sm tabular-nums text-[#E5E8EE]">
                      {lead.leadScore}/100
                    </td>
                    <td className="py-3.5 px-4">
                      <select
                        value={lead.outreachStatus}
                        onChange={(e) => handleStageQuickChange(lead, e.target.value as LeadStage)}
                        className="px-2.5 py-1.5 bg-[#090A0C] border border-white/[0.10] rounded-md text-xs text-[#F4F5F7] outline-none focus:border-white/40"
                      >
                        {LEAD_STAGES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#A1A8B6] tabular-nums">
                      {lead.nextFollowUpDate || 'Not set'}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEditLead(lead, 'email')}
                          title="Email Outreach Draft"
                          className="p-1.5 text-[#A1A8B6] hover:text-[#F4F5F7] border border-white/[0.10] rounded-md cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditLead(lead, 'instagram')}
                          title="Instagram DM Queue"
                          className="p-1.5 text-[#A1A8B6] hover:text-[#F4F5F7] border border-white/[0.10] rounded-md cursor-pointer"
                        >
                          <Instagram className="w-3.5 h-3.5" />
                        </button>
                        {lead.outreachStatus !== 'CONVERTED' && (
                          <button
                            type="button"
                            onClick={() => handleConvertToClient(lead)}
                            title="Convert Lead to Client"
                            className="p-1.5 text-[#A1A8B6] hover:text-emerald-400 border border-white/[0.10] rounded-md cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(lead)}
                          title="Delete Lead"
                          className="p-1.5 text-[#7B8494] hover:text-red-300 border border-white/[0.10] rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#13161B] border border-white/[0.13] rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-5 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
                {editingLead ? `Edit Lead: ${editingLead.brandName}` : 'Add New Lead'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 pt-4 flex items-center gap-1 border-b border-white/[0.08]">
              {(
                [
                  { id: 'profile', label: 'Lead Profile & Research' },
                  { id: 'email', label: 'Email Outreach Draft' },
                  { id: 'instagram', label: 'Instagram DM Queue' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveDrawerTab(tab.id)}
                  className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                    activeDrawerTab === tab.id
                      ? 'border-[#F4F5F7] text-[#F4F5F7]'
                      : 'border-transparent text-[#7B8494] hover:text-[#F4F5F7]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-5">
              {error && (
                <div className="p-3 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-xs text-[#F4F5F7]">
                  {error}
                </div>
              )}

              {duplicateEmailMatch && (
                <div className="p-3 bg-[#1B1F27] border border-amber-400/50 rounded-lg text-xs text-amber-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  Duplicate warning: &quot;{duplicateEmailMatch.brandName}&quot; already uses this email address.
                </div>
              )}

              {activeDrawerTab === 'profile' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Brand Name *</label>
                      <input
                        type="text"
                        required
                        maxLength={140}
                        value={form.brandName}
                        onChange={(e) => setForm({ ...form, brandName: e.target.value })}
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Industry</label>
                      <input
                        type="text"
                        maxLength={100}
                        value={form.industry}
                        onChange={(e) => setForm({ ...form, industry: e.target.value })}
                        placeholder="E-commerce, SaaS, Fitness..."
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Contact Name</label>
                      <input
                        type="text"
                        maxLength={120}
                        value={form.contactName}
                        onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Business Email</label>
                      <input
                        type="email"
                        maxLength={200}
                        value={form.businessEmail}
                        onChange={(e) => setForm({ ...form, businessEmail: e.target.value })}
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Website URL</label>
                      <input
                        type="text"
                        maxLength={300}
                        value={form.website}
                        onChange={(e) => setForm({ ...form, website: e.target.value })}
                        placeholder="https://brand.com"
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Instagram URL</label>
                      <input
                        type="text"
                        maxLength={300}
                        value={form.instagramUrl}
                        onChange={(e) => setForm({ ...form, instagramUrl: e.target.value })}
                        placeholder="https://instagram.com/brand"
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Lead Score (0–100)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={form.leadScore}
                        onChange={(e) => setForm({ ...form, leadScore: Number(e.target.value) })}
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] font-mono outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Outreach Stage</label>
                      <select
                        value={form.outreachStatus}
                        onChange={(e) => setForm({ ...form, outreachStatus: e.target.value as LeadStage })}
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                      >
                        {LEAD_STAGES.map((stage) => (
                          <option key={stage} value={stage}>
                            {stage}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Channel</label>
                      <select
                        value={form.outreachChannel}
                        onChange={(e) => setForm({ ...form, outreachChannel: e.target.value as OutreachChannel })}
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                      >
                        <option value="none">None</option>
                        <option value="email">Email</option>
                        <option value="instagram">Instagram DM</option>
                        <option value="both">Both</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Last Contact Date</label>
                      <input
                        type="date"
                        value={form.lastContactDate}
                        onChange={(e) => setForm({ ...form, lastContactDate: e.target.value })}
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#A1A8B6] mb-1.5">Next Follow-Up Date</label>
                      <input
                        type="date"
                        value={form.nextFollowUpDate}
                        onChange={(e) => setForm({ ...form, nextFollowUpDate: e.target.value })}
                        className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">Research &amp; Content Opportunity Notes</label>
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={form.researchNotes}
                      onChange={(e) => setForm({ ...form, researchNotes: e.target.value })}
                      placeholder="Current content gaps, video editing opportunities, posting cadence..."
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                    />
                  </div>
                </>
              )}

              {activeDrawerTab === 'email' && (
                <div className="space-y-4">
                  <div className="p-3.5 bg-[#090A0C] border border-white/[0.08] rounded-lg text-xs text-[#A1A8B6]">
                    Email delivery API is currently <span className="text-amber-300 font-medium">Disconnected</span>. Save your personalized draft here and mark stage as <span className="text-[#F4F5F7]">MESSAGE READY</span> or <span className="text-[#F4F5F7]">APPROVED</span>. Motionexa OS will never claim an email was sent without confirmation from a connected email provider.
                  </div>
                  <div>
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">Email Subject Line</label>
                    <input
                      type="text"
                      maxLength={200}
                      value={form.draftEmailSubject}
                      onChange={(e) => setForm({ ...form, draftEmailSubject: e.target.value })}
                      placeholder="Quick editing idea for your recent Reels"
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">Personalized Email Body</label>
                    <textarea
                      rows={6}
                      maxLength={3000}
                      value={form.draftEmailBody}
                      onChange={(e) => setForm({ ...form, draftEmailBody: e.target.value })}
                      placeholder="Draft your tailored message here (include an opt-out line for marketing compliance)..."
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                    />
                  </div>
                  <label className="flex items-center gap-2.5 text-xs text-[#F4F5F7] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.unsubscribed}
                      onChange={(e) => setForm({ ...form, unsubscribed: e.target.checked })}
                      className="accent-[#F4F5F7]"
                    />
                    Contact requested unsubscribe (block all future email outreach)
                  </label>
                </div>
              )}

              {activeDrawerTab === 'instagram' && (
                <div className="space-y-4">
                  <div className="p-3.5 bg-[#090A0C] border border-white/[0.08] rounded-lg text-xs text-[#A1A8B6]">
                    Official Meta Instagram Messaging API is <span className="text-amber-300 font-medium">Disconnected</span>. Use this approval queue to draft compliant, personalized DMs. Unofficial browser bots are prohibited.
                  </div>
                  <div>
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">Instagram DM Draft</label>
                    <textarea
                      rows={5}
                      maxLength={1500}
                      value={form.draftInstagramDm}
                      onChange={(e) => setForm({ ...form, draftInstagramDm: e.target.value })}
                      placeholder="Short, genuine opening message referencing a specific Reel or campaign..."
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-white/[0.08] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] disabled:opacity-50 text-[#090A0C] font-semibold text-xs rounded-lg cursor-pointer"
                >
                  {saving ? 'Saving...' : editingLead ? 'Save Lead Changes' : 'Create Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
