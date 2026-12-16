import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  createLead,
  createProject,
  deleteInquiry,
  deleteProject,
  updateInquiryStatus,
  updateProject,
  type ProjectInput,
} from '../../lib/firestoreService';
import {
  formatCurrency,
  PROJECT_SERVICES,
  PROJECT_STATUSES,
  type ClientRecord,
  type CurrencyCode,
  type InquiryRecord,
  type InquiryStatus,
  type PaymentStatus,
  type ProjectRecord,
  type ProjectService,
  type ProjectStatus,
  type UserProfile,
} from '../../types/os';

interface ProjectsViewProps {
  profile: UserProfile;
  projects: ProjectRecord[];
  clients: ClientRecord[];
  currency: CurrencyCode;
}

export function ProjectsView({ profile, projects, clients, currency }: ProjectsViewProps) {
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | 'ALL'>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [form, setForm] = useState<ProjectInput>({
    title: '',
    clientId: 'direct',
    clientUid: profile.role === 'client' ? profile.uid : 'unassigned',
    clientName: profile.role === 'client' ? profile.companyName || profile.displayName : '',
    editorUid: 'unassigned',
    serviceType: 'Short-Form Content',
    numberOfVideos: 4,
    videoDuration: '45s',
    editingRequirements: '',
    referenceLinks: '',
    rawFootageLinks: '',
    deadline: '',
    agreedPrice: 0,
    editorPayout: 0,
    revisionLimit: 2,
    revisionsUsed: 0,
    status: 'NEW',
    paymentStatus: 'unpaid',
  });

  const canCreate = profile.role === 'ceo' || profile.role === 'client';
  const showFinancials = profile.role === 'ceo';

  const visibleProjects = useMemo(() => {
    if (statusFilter === 'ALL') return projects;
    return projects.filter((p) => p.status === statusFilter);
  }, [projects, statusFilter]);

  const handleSelectClient = (clientId: string) => {
    const found = clients.find((c) => c.id === clientId);
    if (!found) {
      setForm((prev) => ({ ...prev, clientId: 'direct' }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      clientId: found.id,
      clientUid: found.ownerUid || 'unassigned',
      clientName: found.company,
      agreedPrice: found.agreedPrice,
      revisionLimit: found.revisionLimit,
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.title.trim()) {
      setError('Project title is required.');
      return;
    }
    setSaving(true);
    try {
      await createProject(form, profile);
      setNotice(
        profile.role === 'client'
          ? 'Project request submitted. Motionexa team will confirm scope and quotation.'
          : `Created project "${form.title}".`
      );
      setModalOpen(false);
      setForm((prev) => ({
        ...prev,
        title: '',
        editingRequirements: '',
        referenceLinks: '',
        rawFootageLinks: '',
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (project: ProjectRecord, nextStatus: ProjectStatus) => {
    setError(null);
    try {
      await updateProject(project.id, { title: project.title, status: nextStatus }, profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update project status.');
    }
  };

  const handlePaymentStatusChange = async (project: ProjectRecord, paymentStatus: PaymentStatus) => {
    setError(null);
    try {
      await updateProject(project.id, { title: project.title, paymentStatus }, profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payment state.');
    }
  };

  const handleAssignEditor = async (project: ProjectRecord, editorUid: string) => {
    setError(null);
    try {
      await updateProject(
        project.id,
        {
          title: project.title,
          editorUid: editorUid.trim() || 'unassigned',
          status: editorUid.trim() && project.status === 'READY FOR ASSIGNMENT' ? 'ASSIGNED' : project.status,
        },
        profile
      );
      setNotice(`Updated assignment on ${project.projectCode}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign editor.');
    }
  };

  const handleDelete = async (project: ProjectRecord) => {
    try {
      await deleteProject(project.id, project.title, profile);
      setNotice(`Deleted project "${project.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete project.');
    }
  };

  const headingByRole: Record<UserProfile['role'], { title: string; subtitle: string }> = {
    ceo: {
      title: 'Project Production Pipeline',
      subtitle: 'Full lifecycle control across all 12 production stages, editor assignments, and payment states.',
    },
    operations: {
      title: 'Operations & Quality Queue',
      subtitle: 'Coordinate project production stages and editor assignments. Financial data is restricted to CEO.',
    },
    editor: {
      title: 'Assigned Editing Projects',
      subtitle: 'View only projects assigned to your account. Stage 2 adds direct file upload and payout tracking.',
    },
    client: {
      title: 'Your Motionexa Projects',
      subtitle: 'Track active production progress and submit new editing requests securely.',
    },
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
            {headingByRole[profile.role].title}
          </h1>
          <p className="mt-1 text-sm text-[#A1A8B6]">{headingByRole[profile.role].subtitle}</p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {profile.role === 'client' ? 'Submit Project Request' : 'Create Project'}
          </button>
        )}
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

      <div className="flex items-center justify-between gap-4">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ProjectStatus | 'ALL')}
          className="px-3.5 py-2 bg-[#13161B] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
        >
          <option value="ALL">All Project Statuses ({projects.length})</option>
          {PROJECT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s} ({projects.filter((p) => p.status === s).length})
            </option>
          ))}
        </select>
        {profile.role === 'editor' && (
          <p className="text-xs text-[#7B8494] font-mono">Your Editor UID: {profile.uid}</p>
        )}
      </div>

      {visibleProjects.length === 0 ? (
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-12 text-center">
          <p className="text-base font-medium text-[#F4F5F7]">No projects found</p>
          <p className="mt-1 text-sm text-[#A1A8B6] max-w-md mx-auto">
            {profile.role === 'editor'
              ? 'You currently have no projects assigned. Share your Editor UID with Operations or the CEO when ready for assignments.'
              : profile.role === 'client'
              ? 'Submit your first editing project request with footage links, references, and target deadline.'
              : 'Create a project manually or launch one directly from an onboarded Client record.'}
          </p>
          {canCreate && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="mt-5 px-4 py-2 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-xs rounded-lg cursor-pointer"
            >
              {profile.role === 'client' ? 'Submit First Request' : 'Create First Project'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {visibleProjects.map((project) => {
            const isTerminal = project.status === 'COMPLETED' || project.status === 'CANCELLED';
            return (
              <div
                key={project.id}
                className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#7B8494] font-mono">
                      <span className="text-[#E5E8EE]">{project.projectCode}</span>
                      <span>·</span>
                      <span>{project.serviceType}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {project.numberOfVideos} video(s) ({project.videoDuration || 'Standard'})
                      </span>
                      <span>·</span>
                      <span>Deadline: {project.deadline || 'TBD'}</span>
                    </div>
                    <h2 className="mt-1.5 font-display text-lg font-semibold text-[#F4F5F7]">
                      {project.title}
                    </h2>
                    <p className="mt-1 text-xs text-[#A1A8B6]">
                      Client: {project.clientName} · Revisions: {project.revisionsUsed}/{project.revisionLimit}
                      {project.editorUid !== 'unassigned' && (
                        <span> · Assigned Editor UID: {project.editorUid}</span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {showFinancials && (
                      <div className="text-right mr-2">
                        <p className="font-mono text-sm font-semibold text-[#E5E8EE] tabular-nums">
                          {formatCurrency(project.agreedPrice, currency)}
                        </p>
                        <p className="font-mono text-[11px] text-[#7B8494] tabular-nums">
                          Payout: {formatCurrency(project.editorPayout, currency)}
                        </p>
                      </div>
                    )}

                    {profile.role === 'ceo' || (profile.role === 'operations' && !isTerminal) ? (
                      <select
                        value={project.status}
                        onChange={(e) => handleStatusChange(project, e.target.value as ProjectStatus)}
                        className="px-3 py-1.5 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-md text-xs text-[#F4F5F7] outline-none"
                      >
                        {PROJECT_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    ) : profile.role === 'editor' && !isTerminal ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-[#A1A8B6]">{project.status}</span>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(project, 'IN PROGRESS')}
                          className="px-3 py-1.5 bg-[#090A0C] hover:bg-[#1B1F27] border border-white/[0.13] text-xs text-[#F4F5F7] rounded-md cursor-pointer"
                        >
                          Mark In Progress
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(project, 'SUBMITTED')}
                          className="px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-xs rounded-md cursor-pointer"
                        >
                          Mark Submitted
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs font-mono font-medium text-[#E5E8EE]">
                        {project.status}
                      </span>
                    )}

                    {showFinancials && (
                      <select
                        value={project.paymentStatus}
                        onChange={(e) => handlePaymentStatusChange(project, e.target.value as PaymentStatus)}
                        className="px-2.5 py-1.5 bg-[#090A0C] border border-white/[0.10] rounded-md text-xs text-[#F4F5F7] outline-none"
                      >
                        <option value="unpaid">Unpaid</option>
                        <option value="pending">Pending</option>
                        <option value="paid">Paid</option>
                      </select>
                    )}

                    {profile.role === 'ceo' && (
                      <button
                        type="button"
                        onClick={() => handleDelete(project)}
                        title="Delete Project"
                        className="p-1.5 text-[#7B8494] hover:text-red-300 border border-white/[0.10] rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {project.editingRequirements && (
                  <p className="text-sm text-[#F4F5F7]/90 leading-relaxed border-t border-white/[0.07] pt-3">
                    {project.editingRequirements}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.07] text-xs text-[#A1A8B6]">
                  <div className="flex flex-wrap items-center gap-4">
                    {project.rawFootageLinks && (
                      <a
                        href={
                          project.rawFootageLinks.startsWith('http')
                            ? project.rawFootageLinks
                            : `https://${project.rawFootageLinks}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#E5E8EE] hover:text-[#F4F5F7]"
                      >
                        Raw Footage <ArrowUpRight className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {project.referenceLinks && (
                      <a
                        href={
                          project.referenceLinks.startsWith('http')
                            ? project.referenceLinks
                            : `https://${project.referenceLinks}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#F4F5F7] hover:text-[#E5E8EE]"
                      >
                        Reference Links <ArrowUpRight className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <span className="text-[#7B8494]">
                      Watermarked preview &amp; QC pipeline activates in Stage 3
                    </span>
                  </div>

                  {(profile.role === 'ceo' || (profile.role === 'operations' && !isTerminal)) && (
                    <div className="flex items-center gap-2">
                      <span className="text-[#7B8494]">Editor UID:</span>
                      <input
                        type="text"
                        defaultValue={project.editorUid === 'unassigned' ? '' : project.editorUid}
                        placeholder="Paste editor UID + Enter"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAssignEditor(project, (e.target as HTMLInputElement).value);
                          }
                        }}
                        className="px-2.5 py-1 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded text-xs font-mono text-[#F4F5F7] placeholder:text-[#5E6675] w-44 outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Project Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#13161B] border border-white/[0.13] rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-5 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
                {profile.role === 'client' ? 'Submit New Project Request' : 'Create Production Project'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#A1A8B6] hover:text-[#F4F5F7] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 space-y-4">
              {error && (
                <div className="p-3 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-xs text-[#F4F5F7]">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs text-[#A1A8B6] mb-1.5">Project Title *</label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="March Short-Form Reels Batch (8 Videos)"
                  className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                />
              </div>

              {profile.role === 'ceo' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">Link Existing Client</label>
                    <select
                      value={form.clientId}
                      onChange={(e) => handleSelectClient(e.target.value)}
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                    >
                      <option value="direct">Direct / Manual Client Name</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.company} ({c.clientName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">Client Display Name *</label>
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
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Service Type</label>
                  <select
                    value={form.serviceType}
                    onChange={(e) => setForm({ ...form, serviceType: e.target.value as ProjectService })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                  >
                    {PROJECT_SERVICES.map((svc) => (
                      <option key={svc} value={svc}>
                        {svc}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Number of Videos</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={form.numberOfVideos}
                    onChange={(e) => setForm({ ...form, numberOfVideos: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Target Deadline</label>
                  <input
                    type="date"
                    value={form.deadline}
                    onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                  />
                </div>
              </div>

              {profile.role === 'ceo' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">Editor Payout ({currency})</label>
                    <input
                      type="number"
                      min={0}
                      max={10000000}
                      value={form.editorPayout}
                      onChange={(e) => setForm({ ...form, editorPayout: Number(e.target.value) })}
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] font-mono outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#A1A8B6] mb-1.5">Payment Status</label>
                    <select
                      value={form.paymentStatus}
                      onChange={(e) => setForm({ ...form, paymentStatus: e.target.value as PaymentStatus })}
                      className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] outline-none"
                    >
                      <option value="unpaid">Unpaid</option>
                      <option value="pending">Pending</option>
                      <option value="paid">Paid</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Raw Footage Link</label>
                  <input
                    type="text"
                    maxLength={1000}
                    value={form.rawFootageLinks}
                    onChange={(e) => setForm({ ...form, rawFootageLinks: e.target.value })}
                    placeholder="Google Drive / Frame.io folder URL"
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A1A8B6] mb-1.5">Reference Video Links</label>
                  <input
                    type="text"
                    maxLength={1000}
                    value={form.referenceLinks}
                    onChange={(e) => setForm({ ...form, referenceLinks: e.target.value })}
                    placeholder="Style reference URLs"
                    className="w-full px-3 py-2 bg-[#090A0C] border border-white/[0.10] focus:border-white/40 rounded-lg text-sm text-[#F4F5F7] placeholder:text-[#5E6675] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#A1A8B6] mb-1.5">Editing Brief &amp; Style Notes</label>
                <textarea
                  rows={3}
                  maxLength={3000}
                  value={form.editingRequirements}
                  onChange={(e) => setForm({ ...form, editingRequirements: e.target.value })}
                  placeholder="Describe pacing, caption style, music direction, and format specs..."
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
                  {saving ? 'Submitting...' : profile.role === 'client' ? 'Submit Request' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface InquiriesViewProps {
  profile: UserProfile;
  inquiries: InquiryRecord[];
  onJumpToLeads: () => void;
}

export function InquiriesView({ profile, inquiries, onJumpToLeads }: InquiriesViewProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleStatus = async (id: string, status: InquiryStatus) => {
    try {
      await updateInquiryStatus(id, status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handlePromoteToLead = async (inq: InquiryRecord) => {
    setError(null);
    try {
      await createLead(
        {
          brandName: inq.companyOrPortfolio || inq.fullName,
          website: '',
          instagramUrl: '',
          businessEmail: inq.email,
          industry: inq.serviceOrRole || 'Inbound Inquiry',
          contactName: inq.fullName,
          leadScore: 80,
          researchNotes: `Inbound website inquiry: ${inq.message}`,
          outreachStatus: 'QUALIFIED',
          outreachChannel: 'email',
          draftEmailSubject: `Following up on your ${inq.serviceOrRole || 'video'} brief`,
          draftEmailBody: '',
          draftInstagramDm: '',
          unsubscribed: false,
          lastContactDate: '',
          nextFollowUpDate: '',
        },
        profile
      );
      await updateInquiryStatus(inq.id, 'converted');
      setNotice(`Promoted "${inq.fullName}" to Leads CRM.`);
      onJumpToLeads();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to convert inquiry to lead.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] tracking-tight">
          Website Inquiries &amp; Editor Applications
        </h1>
        <p className="mt-1 text-sm text-[#A1A8B6]">
          Submissions captured live from the public Contact and Careers pages.
        </p>
      </div>

      {notice && (
        <div className="p-3.5 bg-[#13161B] border border-emerald-500/40 rounded-lg text-sm text-emerald-300 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-[#1B1F27] border border-white/[0.16] rounded-lg text-sm text-[#F4F5F7]">
          {error}
        </div>
      )}

      {inquiries.length === 0 ? (
        <div className="bg-[#13161B] border border-white/[0.08] rounded-xl p-12 text-center">
          <p className="text-base font-medium text-[#F4F5F7]">No public submissions yet</p>
          <p className="mt-1 text-sm text-[#A1A8B6]">
            Test the public Contact or Careers forms on the Motionexa website—entries appear here instantly.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {inquiries.map((inq) => (
            <div key={inq.id} className="bg-[#13161B] border border-white/[0.08] rounded-xl p-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#7B8494]">
                    <span className="text-[#E5E8EE] font-medium">
                      {inq.inquiryType === 'career_application'
                        ? 'Editor Application'
                        : 'Project Quote Inquiry'}
                    </span>
                    <span>·</span>
                    <span>{inq.serviceOrRole}</span>
                    <span>·</span>
                    <span className="capitalize">{inq.status}</span>
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-[#F4F5F7]">
                    {inq.fullName} — <span className="text-[#A1A8B6] font-normal">{inq.email}</span>
                  </h2>
                  {inq.companyOrPortfolio && (
                    <p className="text-xs text-[#A1A8B6] mt-0.5">
                      Company / Portfolio: {inq.companyOrPortfolio}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {inq.inquiryType !== 'career_application' && inq.status !== 'converted' && (
                    <button
                      type="button"
                      onClick={() => handlePromoteToLead(inq)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] font-semibold text-xs rounded-md cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Add to Leads
                    </button>
                  )}
                  {inq.status === 'new' && (
                    <button
                      type="button"
                      onClick={() => handleStatus(inq.id, 'reviewed')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#090A0C] border border-white/[0.13] text-xs text-[#F4F5F7] rounded-md cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Reviewed
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteInquiry(inq.id)}
                    title="Delete Inquiry"
                    className="p-1.5 text-[#7B8494] hover:text-red-300 border border-white/[0.10] rounded-md cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-sm text-[#F4F5F7]/90 leading-relaxed border-t border-white/[0.07] pt-3">
                {inq.message}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
