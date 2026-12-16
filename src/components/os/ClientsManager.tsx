import React, { useMemo, useState } from 'react';
import { FolderPlus, Plus, Search, Trash2, X } from 'lucide-react';
import {
  createClient,
  createProject,
  deleteClient,
  updateClient,
  type ClientInput,
} from '../../lib/firestoreService';
import {
  CLIENT_SERVICES,
  formatCurrency,
  type ClientRecord,
  type ClientService,
  type ClientStatus,
  type CurrencyCode,
  type ProjectService,
  type UserProfile,
} from '../../types/os';

interface ClientsManagerProps {
  profile: UserProfile;
  clients: ClientRecord[];
  currency: CurrencyCode;
  onJumpToProjects: () => void;
}

const EMPTY_CLIENT: ClientInput = {
  ownerUid: 'unassigned',
  clientName: '',
  email: '',
  company: '',
  serviceRequested: 'Short-Form Content',
  numberOfVideos: 4,
  videoDuration: '30–60 sec',
  editingRequirements: '',
  referenceLinks: '',
  deadline: '',
  agreedPrice: 0,
  revisionLimit: 2,
  status: 'onboarding',
};

export function ClientsManager({
  profile,
  clients,
  currency,
  onJumpToProjects,
}: ClientsManagerProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ClientStatus | 'all'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientRecord | null>(null);
  const [form, setForm] = useState<ClientInput>(EMPTY_CLIENT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.company.toLowerCase().includes(q) ||
        c.clientName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.serviceRequested.toLowerCase().includes(q)
      );
    });
  }, [clients, search, statusFilter]);

  const openNew = () => {
    setEditingClient(null);
    setForm(EMPTY_CLIENT);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (client: ClientRecord) => {
    setEditingClient(client);
    setForm({
      ownerUid: client.ownerUid,
      clientName: client.clientName,
      email: client.email,
      company: client.company,
      serviceRequested: client.serviceRequested,
      numberOfVideos: client.numberOfVideos,
      videoDuration: client.videoDuration,
      editingRequirements: client.editingRequirements,
      referenceLinks: client.referenceLinks,
      deadline: client.deadline,
      agreedPrice: client.agreedPrice,
      revisionLimit: client.revisionLimit,
      status: client.status,
    });
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.clientName.trim() || !form.company.trim()) {
      setError('Client name and company name are required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError('Please enter a valid client email address.');
      return;
    }
    setSaving(true);
    try {
      if (editingClient) {
        await updateClient(editingClient.id, form, profile);
        setNotice(`Updated client "${form.company}".`);
      } else {
        await createClient(form, profile);
        setNotice(`Onboarded client "${form.company}".`);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save client record.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateProjectFromClient = async (client: ClientRecord) => {
    setError(null);
    const mappedService: ProjectService =
      client.serviceRequested === 'Full Retainer' ? 'Video Editing' : client.serviceRequested;
    try {
      await createProject(
        {
          title: `${client.company} — ${client.serviceRequested}`,
          clientId: client.id,
          clientUid: client.ownerUid || 'unassigned',
          clientName: client.company,
          editorUid: 'unassigned',
          serviceType: mappedService,
          numberOfVideos: Math.max(1, client.numberOfVideos || 1),
          videoDuration: client.videoDuration || '60s',
          editingRequirements: client.editingRequirements || 'Refer to client brief',
          referenceLinks: client.referenceLinks || '',
          rawFootageLinks: '',
          deadline: client.deadline || '',
          agreedPrice: client.agreedPrice || 0,
          editorPayout: 0,
          revisionLimit: client.revisionLimit || 2,
          revisionsUsed: 0,
          status: 'PAYMENT PENDING',
          paymentStatus: 'pending',
        },
        profile
      );
      setNotice(`Created production project for "${client.company}".`);
      onJumpToProjects();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project for client.');
    }
  };

  const handleDelete = async (client: ClientRecord) => {
    try {
      await deleteClient(client.id, client.company, profile);
      setNotice(`Removed client "${client.company}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete client.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
            Client Management
          </h1>
          <p className="mt-1 text-sm text-[#A1A8B6]">
            Store client agreements, editing style requirements, reference links, agreed pricing, and revision limits.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Client
        </button>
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

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#7B8494] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, client name, email, or service..."
            className="w-full pl-10 pr-4 py-2.5 bg-[#13161B] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ClientStatus | 'all')}
          className="px-3.5 py-2.5 bg-[#13161B] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
        >
          <option value="all">All Statuses ({clients.length})</option>
          <option value="onboarding">Onboarding</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="completed">Completed</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      <div className="bg-[#13161B] border border-white/[0.08] rounded-xl overflow-hidden">
        {filteredClients.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-base font-medium text-[#F4F5F7]">No clients recorded yet</p>
            <p className="mt-1 text-sm text-[#A1A8B6] max-w-md mx-auto">
              Add your first agency client or convert a qualified lead from Leads CRM to manage retainers and spin up production projects.
            </p>
            <button
              type="button"
              onClick={openNew}
              className="mt-5 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-xs rounded-lg cursor-pointer"
            >
              Onboard First Client
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-xs text-[#7B8494]">
                  <th className="py-3.5 px-4 font-medium">Company &amp; Contact</th>
                  <th className="py-3.5 px-4 font-medium">Service Scope</th>
                  <th className="py-3.5 px-4 font-medium text-right">Agreed Price</th>
                  <th className="py-3.5 px-4 font-medium">Revisions / Deadline</th>
                  <th className="py-3.5 px-4 font-medium">Status</th>
                  <th className="py-3.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07] text-sm">
                {filteredClients.map((client) => (
                  <tr key={client.id} className="hover:bg-[#1B1F27]/60 transition-colors">
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => openEdit(client)}
                        className="font-semibold text-[#F4F5F7] hover:text-[#E5E8EE] text-left cursor-pointer"
                      >
                        {client.company}
                      </button>
                      <p className="text-xs text-[#7B8494] mt-0.5">
                        {client.clientName} · {client.email}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="text-xs text-[#F4F5F7] font-medium">{client.serviceRequested}</p>
                      <p className="text-xs text-[#7B8494] mt-0.5 font-mono tabular-nums">
                        {client.numberOfVideos} video(s) · {client.videoDuration || 'Standard'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-sm text-[#E5E8EE] tabular-nums">
                      {formatCurrency(client.agreedPrice, currency)}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#A1A8B6] font-mono tabular-nums">
                      {client.revisionLimit} rev · {client.deadline || 'Flexible'}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-medium capitalize ${
                          client.status === 'active'
                            ? 'text-emerald-400'
                            : client.status === 'onboarding'
                            ? 'text-[#E5E8EE]'
                            : 'text-[#7B8494]'
                        }`}
                      >
                        {client.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleCreateProjectFromClient(client)}
                          title="Launch Project from Client Brief"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#F4F5F7] hover:bg-[#1B1F27] bg-[#090A0C] border border-white/[0.10] rounded-md whitespace-nowrap cursor-pointer"
                        >
                          <FolderPlus className="w-3.5 h-3.5 text-[#E5E8EE]" />
                          New Project
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(client)}
                          title="Delete Client"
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
                {editingClient ? `Edit Client: ${editingClient.company}` : 'Onboard New Client'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {error && (
                <div className="p-3 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-xs text-[#F4F5F7]">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Company / Brand Name *</label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={form.company}
                    onChange={(e) => setForm({ ...form, company: e.target.value })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Primary Contact Name *</label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={form.clientName}
                    onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Client Email *</label>
                  <input
                    type="email"
                    required
                    maxLength={200}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Service Requested</label>
                  <select
                    value={form.serviceRequested}
                    onChange={(e) => setForm({ ...form, serviceRequested: e.target.value as ClientService })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                  >
                    {CLIENT_SERVICES.map((svc) => (
                      <option key={svc} value={svc}>
                        {svc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Videos Count</label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={form.numberOfVideos}
                    onChange={(e) => setForm({ ...form, numberOfVideos: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Video Duration</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={form.videoDuration}
                    onChange={(e) => setForm({ ...form, videoDuration: e.target.value })}
                    placeholder="45s / 15 min"
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Agreed Price ({currency})</label>
                  <input
                    type="number"
                    min={0}
                    max={10000000}
                    value={form.agreedPrice}
                    onChange={(e) => setForm({ ...form, agreedPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Revision Limit</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={form.revisionLimit}
                    onChange={(e) => setForm({ ...form, revisionLimit: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] font-mono outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Target Deadline</label>
                  <input
                    type="date"
                    value={form.deadline}
                    onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Account Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as ClientStatus })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                  >
                    <option value="onboarding">Onboarding</option>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="completed">Completed</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Linked Portal User UID</label>
                  <input
                    type="text"
                    maxLength={128}
                    value={form.ownerUid}
                    onChange={(e) => setForm({ ...form, ownerUid: e.target.value })}
                    placeholder="unassigned"
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-xs font-mono text-[#F4F5F7] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#A1A8B6] mb-1.5">Reference Video Links</label>
                <input
                  type="text"
                  maxLength={1000}
                  value={form.referenceLinks}
                  onChange={(e) => setForm({ ...form, referenceLinks: e.target.value })}
                  placeholder="https://youtube.com/..., https://instagram.com/..."
                  className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs text-[#A1A8B6] mb-1.5">Editing Style &amp; Requirements</label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={form.editingRequirements}
                  onChange={(e) => setForm({ ...form, editingRequirements: e.target.value })}
                  placeholder="Brand fonts, pacing style, subtitle treatment, color preferences..."
                  className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                />
              </div>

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
                  {saving ? 'Saving...' : editingClient ? 'Save Client' : 'Onboard Client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
