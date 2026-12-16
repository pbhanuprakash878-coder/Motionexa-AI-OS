import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  type ActivityCategory,
  type ActivityLogRecord,
  type AgentApprovalActionType,
  type AgentApprovalRecord,
  type AgentTaskRecord,
  type AiAgentRecord,
  type AiAgentSlug,
  type AiAgentStatus,
  type AutomationControlRecord,
  type AutomationRunRecord,
  type ClientRecord,
  type ClientService,
  type ClientStatus,
  type CompanySettingsRecord,
  type CurrencyCode,
  type EditorApplicationRecord,
  type EditorApplicationStage,
  type EditorCandidateRecord,
  type EditorCandidateStatus,
  FIELD_LIMITS,
  type InquiryRecord,
  type InquiryStatus,
  type InquiryType,
  type LeadRecord,
  type LeadStage,
  type NotificationRecord,
  type NotificationSeverity,
  type OutreachApprovalStatus,
  type OutreachChannel,
  type OutreachLinkedEntityType,
  type OutreachMessageChannel,
  type OutreachMessageDirection,
  type OutreachMessageRecord,
  type OutreachMessageStatus,
  type PaymentStatus,
  type ProjectRecord,
  type ProjectService,
  type ProjectStatus,
  type ProspectResearchRecord,
  type ProspectResearchStatus,
  type RecruitmentActivityRecord,
  type RecruitmentEventType,
  type ResearchJobRecord,
  type ResearchJobStatus,
  type ResearchJobType,
  type ResearchScheduleCadence,
  type ResearchSourceRecord,
  type SuppressionChannel,
  type SuppressionEntryRecord,
  type SuppressionReason,
  type UserProfile,
  type UserRole,
  type UserStatus,
  type WatermarkPosition,
  clampNum,
  makeSafeDocId,
  sanitizeStr,
} from '../types/os';

const QUERY_LIMIT = 100;

export async function logActivity(params: {
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  category: ActivityCategory;
  action: string;
  details: string;
}): Promise<void> {
  const logId = makeSafeDocId('log');
  const path = `activityLogs/${logId}`;
  try {
    await setDoc(doc(db, 'activityLogs', logId), {
      actorUid: sanitizeStr(params.actorUid, FIELD_LIMITS.id),
      actorName: sanitizeStr(params.actorName || 'User', FIELD_LIMITS.displayName),
      actorRole: params.actorRole,
      category: params.category,
      action: sanitizeStr(params.action, FIELD_LIMITS.actionText),
      details: sanitizeStr(params.details, FIELD_LIMITS.detailsText),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitPublicInquiry(input: {
  inquiryType: InquiryType;
  fullName: string;
  email: string;
  companyOrPortfolio: string;
  serviceOrRole: string;
  message: string;
}): Promise<string> {
  const id = makeSafeDocId('inq');
  const path = `inquiries/${id}`;
  try {
    await setDoc(doc(db, 'inquiries', id), {
      inquiryType: input.inquiryType,
      fullName: sanitizeStr(input.fullName, FIELD_LIMITS.displayName),
      email: sanitizeStr(input.email, FIELD_LIMITS.email),
      companyOrPortfolio: sanitizeStr(input.companyOrPortfolio, FIELD_LIMITS.url),
      serviceOrRole: sanitizeStr(input.serviceOrRole, FIELD_LIMITS.displayName),
      message: sanitizeStr(input.message, FIELD_LIMITS.inquiryMessage),
      status: 'new' as InquiryStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInquiryStatus(inquiryId: string, status: InquiryStatus): Promise<void> {
  const path = `inquiries/${inquiryId}`;
  try {
    await updateDoc(doc(db, 'inquiries', inquiryId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInquiry(inquiryId: string): Promise<void> {
  const path = `inquiries/${inquiryId}`;
  try {
    await deleteDoc(doc(db, 'inquiries', inquiryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- LEADS CRM ---

export interface LeadInput {
  brandName: string;
  website: string;
  instagramUrl: string;
  businessEmail: string;
  industry: string;
  contactName: string;
  leadScore: number;
  researchNotes: string;
  outreachStatus: LeadStage;
  outreachChannel: OutreachChannel;
  draftEmailSubject: string;
  draftEmailBody: string;
  draftInstagramDm: string;
  unsubscribed: boolean;
  lastContactDate: string;
  nextFollowUpDate: string;
}

export async function createLead(input: LeadInput, actor: UserProfile): Promise<string> {
  const id = makeSafeDocId('lead');
  const path = `leads/${id}`;
  try {
    await setDoc(doc(db, 'leads', id), {
      brandName: sanitizeStr(input.brandName, FIELD_LIMITS.brandName),
      website: sanitizeStr(input.website, FIELD_LIMITS.url),
      instagramUrl: sanitizeStr(input.instagramUrl, FIELD_LIMITS.url),
      businessEmail: sanitizeStr(input.businessEmail, FIELD_LIMITS.email),
      industry: sanitizeStr(input.industry, FIELD_LIMITS.industry),
      contactName: sanitizeStr(input.contactName, FIELD_LIMITS.contactName),
      leadScore: clampNum(Number(input.leadScore), 0, 100),
      researchNotes: sanitizeStr(input.researchNotes, FIELD_LIMITS.researchNotes),
      outreachStatus: input.outreachStatus,
      outreachChannel: input.outreachChannel,
      draftEmailSubject: sanitizeStr(input.draftEmailSubject, FIELD_LIMITS.emailSubject),
      draftEmailBody: sanitizeStr(input.draftEmailBody, FIELD_LIMITS.emailBody),
      draftInstagramDm: sanitizeStr(input.draftInstagramDm, FIELD_LIMITS.instagramDm),
      unsubscribed: Boolean(input.unsubscribed),
      lastContactDate: sanitizeStr(input.lastContactDate, FIELD_LIMITS.dateStr),
      nextFollowUpDate: sanitizeStr(input.nextFollowUpDate, FIELD_LIMITS.dateStr),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'lead',
      action: `Added lead ${sanitizeStr(input.brandName, 80)}`,
      details: `Stage: ${input.outreachStatus} · Score: ${clampNum(Number(input.leadScore), 0, 100)}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLead(leadId: string, input: Partial<LeadInput>, actor: UserProfile): Promise<void> {
  const path = `leads/${leadId}`;
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (input.brandName !== undefined) updates.brandName = sanitizeStr(input.brandName, FIELD_LIMITS.brandName);
  if (input.website !== undefined) updates.website = sanitizeStr(input.website, FIELD_LIMITS.url);
  if (input.instagramUrl !== undefined) updates.instagramUrl = sanitizeStr(input.instagramUrl, FIELD_LIMITS.url);
  if (input.businessEmail !== undefined) updates.businessEmail = sanitizeStr(input.businessEmail, FIELD_LIMITS.email);
  if (input.industry !== undefined) updates.industry = sanitizeStr(input.industry, FIELD_LIMITS.industry);
  if (input.contactName !== undefined) updates.contactName = sanitizeStr(input.contactName, FIELD_LIMITS.contactName);
  if (input.leadScore !== undefined) updates.leadScore = clampNum(Number(input.leadScore), 0, 100);
  if (input.researchNotes !== undefined) updates.researchNotes = sanitizeStr(input.researchNotes, FIELD_LIMITS.researchNotes);
  if (input.outreachStatus !== undefined) updates.outreachStatus = input.outreachStatus;
  if (input.outreachChannel !== undefined) updates.outreachChannel = input.outreachChannel;
  if (input.draftEmailSubject !== undefined) updates.draftEmailSubject = sanitizeStr(input.draftEmailSubject, FIELD_LIMITS.emailSubject);
  if (input.draftEmailBody !== undefined) updates.draftEmailBody = sanitizeStr(input.draftEmailBody, FIELD_LIMITS.emailBody);
  if (input.draftInstagramDm !== undefined) updates.draftInstagramDm = sanitizeStr(input.draftInstagramDm, FIELD_LIMITS.instagramDm);
  if (input.unsubscribed !== undefined) updates.unsubscribed = Boolean(input.unsubscribed);
  if (input.lastContactDate !== undefined) updates.lastContactDate = sanitizeStr(input.lastContactDate, FIELD_LIMITS.dateStr);
  if (input.nextFollowUpDate !== undefined) updates.nextFollowUpDate = sanitizeStr(input.nextFollowUpDate, FIELD_LIMITS.dateStr);

  try {
    await updateDoc(doc(db, 'leads', leadId), updates);
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'lead',
      action: `Updated lead ${input.brandName || leadId}`,
      details: input.outreachStatus ? `Status updated to ${input.outreachStatus}` : 'Lead record modified',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteLead(leadId: string, brandName: string, actor: UserProfile): Promise<void> {
  const path = `leads/${leadId}`;
  try {
    await deleteDoc(doc(db, 'leads', leadId));
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'lead',
      action: `Removed lead ${sanitizeStr(brandName, 80)}`,
      details: 'Deleted from Leads CRM',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- CLIENTS ---

export interface ClientInput {
  ownerUid: string;
  clientName: string;
  email: string;
  company: string;
  serviceRequested: ClientService;
  numberOfVideos: number;
  videoDuration: string;
  editingRequirements: string;
  referenceLinks: string;
  deadline: string;
  agreedPrice: number;
  revisionLimit: number;
  status: ClientStatus;
}

export async function createClient(input: ClientInput, actor: UserProfile): Promise<string> {
  const id = makeSafeDocId('cli');
  const path = `clients/${id}`;
  const safeOwnerUid = sanitizeStr(input.ownerUid || 'unassigned', FIELD_LIMITS.id).replace(/[^a-zA-Z0-9_-]/g, '') || 'unassigned';
  try {
    await setDoc(doc(db, 'clients', id), {
      ownerUid: safeOwnerUid,
      clientName: sanitizeStr(input.clientName, FIELD_LIMITS.clientName),
      email: sanitizeStr(input.email, FIELD_LIMITS.email),
      company: sanitizeStr(input.company, FIELD_LIMITS.company),
      serviceRequested: input.serviceRequested,
      numberOfVideos: clampNum(Number(input.numberOfVideos), 0, 1000),
      videoDuration: sanitizeStr(input.videoDuration, FIELD_LIMITS.videoDuration),
      editingRequirements: sanitizeStr(input.editingRequirements, FIELD_LIMITS.editingRequirements),
      referenceLinks: sanitizeStr(input.referenceLinks, FIELD_LIMITS.referenceLinks),
      deadline: sanitizeStr(input.deadline, FIELD_LIMITS.dateStr),
      agreedPrice: clampNum(Number(input.agreedPrice), 0, 10000000),
      revisionLimit: clampNum(Number(input.revisionLimit), 0, 50),
      status: input.status,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'client',
      action: `Onboarded client ${sanitizeStr(input.company, 80)}`,
      details: `${input.clientName} · ${input.serviceRequested}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateClient(clientId: string, input: Partial<ClientInput>, actor: UserProfile): Promise<void> {
  const path = `clients/${clientId}`;
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (input.ownerUid !== undefined) {
    updates.ownerUid = sanitizeStr(input.ownerUid || 'unassigned', FIELD_LIMITS.id).replace(/[^a-zA-Z0-9_-]/g, '') || 'unassigned';
  }
  if (input.clientName !== undefined) updates.clientName = sanitizeStr(input.clientName, FIELD_LIMITS.clientName);
  if (input.email !== undefined) updates.email = sanitizeStr(input.email, FIELD_LIMITS.email);
  if (input.company !== undefined) updates.company = sanitizeStr(input.company, FIELD_LIMITS.company);
  if (input.serviceRequested !== undefined) updates.serviceRequested = input.serviceRequested;
  if (input.numberOfVideos !== undefined) updates.numberOfVideos = clampNum(Number(input.numberOfVideos), 0, 1000);
  if (input.videoDuration !== undefined) updates.videoDuration = sanitizeStr(input.videoDuration, FIELD_LIMITS.videoDuration);
  if (input.editingRequirements !== undefined) updates.editingRequirements = sanitizeStr(input.editingRequirements, FIELD_LIMITS.editingRequirements);
  if (input.referenceLinks !== undefined) updates.referenceLinks = sanitizeStr(input.referenceLinks, FIELD_LIMITS.referenceLinks);
  if (input.deadline !== undefined) updates.deadline = sanitizeStr(input.deadline, FIELD_LIMITS.dateStr);
  if (input.agreedPrice !== undefined) updates.agreedPrice = clampNum(Number(input.agreedPrice), 0, 10000000);
  if (input.revisionLimit !== undefined) updates.revisionLimit = clampNum(Number(input.revisionLimit), 0, 50);
  if (input.status !== undefined) updates.status = input.status;

  try {
    await updateDoc(doc(db, 'clients', clientId), updates);
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'client',
      action: `Updated client ${input.company || clientId}`,
      details: input.status ? `Status: ${input.status}` : 'Client profile updated',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClient(clientId: string, company: string, actor: UserProfile): Promise<void> {
  const path = `clients/${clientId}`;
  try {
    await deleteDoc(doc(db, 'clients', clientId));
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'client',
      action: `Removed client ${sanitizeStr(company, 80)}`,
      details: 'Deleted from Client Directory',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- PROJECTS ---

export interface ProjectInput {
  projectCode?: string;
  title: string;
  clientId: string;
  clientUid: string;
  clientName: string;
  editorUid: string;
  serviceType: ProjectService;
  numberOfVideos: number;
  videoDuration: string;
  editingRequirements: string;
  referenceLinks: string;
  rawFootageLinks: string;
  deadline: string;
  agreedPrice: number;
  editorPayout: number;
  revisionLimit: number;
  revisionsUsed: number;
  status: ProjectStatus;
  paymentStatus: PaymentStatus;
}

export async function createProject(input: ProjectInput, actor: UserProfile): Promise<string> {
  const id = makeSafeDocId('prj');
  const path = `projects/${id}`;
  const code = input.projectCode?.trim() || `MX-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 900))}`;
  const isClientSelfRequest = actor.role === 'client';

  try {
    await setDoc(doc(db, 'projects', id), {
      projectCode: sanitizeStr(code, FIELD_LIMITS.projectCode),
      title: sanitizeStr(input.title, FIELD_LIMITS.projectTitle),
      clientId: sanitizeStr(input.clientId || 'direct', FIELD_LIMITS.id).replace(/[^a-zA-Z0-9_-]/g, '') || 'direct',
      clientUid: isClientSelfRequest
        ? actor.uid
        : sanitizeStr(input.clientUid || 'unassigned', FIELD_LIMITS.id).replace(/[^a-zA-Z0-9_-]/g, '') || 'unassigned',
      clientName: sanitizeStr(input.clientName || actor.displayName, FIELD_LIMITS.clientName),
      editorUid: isClientSelfRequest
        ? 'unassigned'
        : sanitizeStr(input.editorUid || 'unassigned', FIELD_LIMITS.id).replace(/[^a-zA-Z0-9_-]/g, '') || 'unassigned',
      serviceType: input.serviceType,
      numberOfVideos: clampNum(Number(input.numberOfVideos), 1, 500),
      videoDuration: sanitizeStr(input.videoDuration, FIELD_LIMITS.videoDuration),
      editingRequirements: sanitizeStr(input.editingRequirements, FIELD_LIMITS.projectRequirements),
      referenceLinks: sanitizeStr(input.referenceLinks, FIELD_LIMITS.referenceLinks),
      rawFootageLinks: sanitizeStr(input.rawFootageLinks, FIELD_LIMITS.referenceLinks),
      deadline: sanitizeStr(input.deadline, FIELD_LIMITS.dateStr),
      agreedPrice: isClientSelfRequest ? 0 : clampNum(Number(input.agreedPrice), 0, 10000000),
      editorPayout: isClientSelfRequest ? 0 : clampNum(Number(input.editorPayout), 0, 10000000),
      revisionLimit: clampNum(Number(input.revisionLimit), 0, 50),
      revisionsUsed: 0,
      status: isClientSelfRequest ? 'NEW' : input.status,
      paymentStatus: isClientSelfRequest ? 'unpaid' : input.paymentStatus,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'project',
      action: `Created project ${code}: ${sanitizeStr(input.title, 70)}`,
      details: `${input.serviceType} · ${input.numberOfVideos} deliverable(s)`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProject(
  projectId: string,
  updatesInput: Partial<ProjectInput>,
  actor: UserProfile
): Promise<void> {
  const path = `projects/${projectId}`;
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };

  if (actor.role === 'editor') {
    if (updatesInput.status && (updatesInput.status === 'IN PROGRESS' || updatesInput.status === 'SUBMITTED')) {
      updates.status = updatesInput.status;
    }
  } else if (actor.role === 'operations') {
    if (updatesInput.status !== undefined) updates.status = updatesInput.status;
    if (updatesInput.editorUid !== undefined) {
      updates.editorUid = sanitizeStr(updatesInput.editorUid || 'unassigned', FIELD_LIMITS.id).replace(/[^a-zA-Z0-9_-]/g, '') || 'unassigned';
    }
    if (updatesInput.revisionsUsed !== undefined) updates.revisionsUsed = clampNum(Number(updatesInput.revisionsUsed), 0, 50);
  } else if (actor.role === 'ceo') {
    if (updatesInput.title !== undefined) updates.title = sanitizeStr(updatesInput.title, FIELD_LIMITS.projectTitle);
    if (updatesInput.status !== undefined) updates.status = updatesInput.status;
    if (updatesInput.paymentStatus !== undefined) updates.paymentStatus = updatesInput.paymentStatus;
    if (updatesInput.editorUid !== undefined) {
      updates.editorUid = sanitizeStr(updatesInput.editorUid || 'unassigned', FIELD_LIMITS.id).replace(/[^a-zA-Z0-9_-]/g, '') || 'unassigned';
    }
    if (updatesInput.agreedPrice !== undefined) updates.agreedPrice = clampNum(Number(updatesInput.agreedPrice), 0, 10000000);
    if (updatesInput.editorPayout !== undefined) updates.editorPayout = clampNum(Number(updatesInput.editorPayout), 0, 10000000);
    if (updatesInput.deadline !== undefined) updates.deadline = sanitizeStr(updatesInput.deadline, FIELD_LIMITS.dateStr);
    if (updatesInput.revisionsUsed !== undefined) updates.revisionsUsed = clampNum(Number(updatesInput.revisionsUsed), 0, 50);
  }

  try {
    await updateDoc(doc(db, 'projects', projectId), updates);
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'project',
      action: `Updated project ${updatesInput.title || projectId}`,
      details: updatesInput.status ? `Status set to ${updatesInput.status}` : 'Project fields updated',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProject(projectId: string, title: string, actor: UserProfile): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'project',
      action: `Deleted project ${sanitizeStr(title, 80)}`,
      details: 'Removed by CEO',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- AI AGENTS & SETTINGS INITIALIZATION ---

const DEFAULT_AGENTS: Array<{
  slug: AiAgentSlug;
  name: string;
  description: string;
  integrationState: 'disconnected';
}> = [
  {
    slug: 'sales',
    name: 'AI Sales Agent',
    description: 'Evaluates approved prospects, scores video editing fit, prepares personalized compliant Email & Instagram outreach drafts, and tracks follow-ups.',
    integrationState: 'disconnected',
  },
  {
    slug: 'client_management',
    name: 'AI Client Management Agent',
    description: 'Triages client enquiries, flags missing brief specs, prepares structured quotations, and builds onboarding checklists.',
    integrationState: 'disconnected',
  },
  {
    slug: 'editor_hiring',
    name: 'AI Editor Hiring Agent',
    description: 'Evaluates editor applications and portfolios, scores editing skills, and prepares test-edit tasks for CEO approval.',
    integrationState: 'disconnected',
  },
  {
    slug: 'project_management',
    name: 'AI Project Management Agent',
    description: 'Recommends optimal editor assignments based on real workload, builds milestones, and audits payment & approval release gates.',
    integrationState: 'disconnected',
  },
  {
    slug: 'notifications',
    name: 'AI Notification Agent',
    description: 'Monitors project deadlines, revisions, editor applications, and pending payments to publish prioritized alerts.',
    integrationState: 'disconnected',
  },
  {
    slug: 'ceo_assistant',
    name: 'CEO AI Assistant',
    description: 'Private executive advisor answering live revenue, pipeline, workload, and risk questions strictly from actual Firestore records.',
    integrationState: 'disconnected',
  },
];

export async function initializeAgencyWorkspace(actor: UserProfile): Promise<void> {
  if (actor.role !== 'ceo') return;

  // 1. Initialize companySettings/general if absent
  const settingsRef = doc(db, 'companySettings', 'general');
  try {
    const existingSettings = await getDoc(settingsRef);
    if (!existingSettings.exists()) {
      await setDoc(settingsRef, {
        companyName: 'Motionexa Agency',
        companyEmail: actor.email,
        watermarkText: 'MOTIONEXA PREVIEW',
        watermarkPosition: 'bottom-right' as WatermarkPosition,
        watermarkOpacity: 45,
        watermarkSize: 24,
        defaultRevisionLimit: 2,
        defaultTurnaroundDays: 5,
        monthlyOperatingExpenses: 0,
        currency: 'USD' as CurrencyCode,
        emailProviderStatus: 'disconnected',
        instagramApiStatus: 'disconnected',
        razorpayStatus: 'disconnected',
        updatedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'companySettings/general');
  }

  // 2. Initialize the 6 AI agent control records (never mark connected until a real run completes)
  for (const def of DEFAULT_AGENTS) {
    const agentRef = doc(db, 'aiAgents', def.slug);
    try {
      const snap = await getDoc(agentRef);
      if (!snap.exists()) {
        await setDoc(agentRef, {
          name: def.name,
          slug: def.slug,
          status: 'paused' as AiAgentStatus,
          integrationState: def.integrationState,
          description: def.description,
          tasksCompleted: 0,
          lastActionSummary: 'Configured — awaiting first verified execution',
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `aiAgents/${def.slug}`);
    }
  }
}

export async function toggleAiAgentStatus(agent: AiAgentRecord, actor: UserProfile): Promise<void> {
  const nextStatus: AiAgentStatus = agent.status === 'active' ? 'paused' : 'active';
  const path = `aiAgents/${agent.id}`;
  const hasVerifiedRun = Number(agent.tasksCompleted || 0) > 0;
  try {
    await updateDoc(doc(db, 'aiAgents', agent.id), {
      status: nextStatus,
      integrationState: hasVerifiedRun ? 'connected' : 'disconnected',
      lastActionSummary:
        nextStatus === 'active'
          ? hasVerifiedRun
            ? 'Activated by CEO — verified Gemini backend active'
            : 'Activated by CEO — awaiting first verified execution'
          : 'Paused by CEO — execution blocked until reactivated',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'agent',
      action: `${nextStatus === 'active' ? 'Activated' : 'Paused'} ${agent.name}`,
      details: 'Gemini backend agent control updated',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveCompanySettings(
  settings: Omit<CompanySettingsRecord, 'id' | 'updatedBy' | 'createdAt' | 'updatedAt'>,
  actor: UserProfile
): Promise<void> {
  const path = 'companySettings/general';
  try {
    const ref = doc(db, 'companySettings', 'general');
    const existing = await getDoc(ref);
    const payload = {
      companyName: sanitizeStr(settings.companyName, FIELD_LIMITS.companyName),
      companyEmail: sanitizeStr(settings.companyEmail, FIELD_LIMITS.email),
      watermarkText: sanitizeStr(settings.watermarkText, FIELD_LIMITS.watermarkText),
      watermarkPosition: settings.watermarkPosition,
      watermarkOpacity: clampNum(Number(settings.watermarkOpacity), 10, 100),
      watermarkSize: clampNum(Number(settings.watermarkSize), 12, 72),
      defaultRevisionLimit: clampNum(Number(settings.defaultRevisionLimit), 1, 20),
      defaultTurnaroundDays: clampNum(Number(settings.defaultTurnaroundDays), 1, 60),
      monthlyOperatingExpenses: clampNum(Number(settings.monthlyOperatingExpenses), 0, 10000000),
      currency: settings.currency,
      emailProviderStatus: settings.emailProviderStatus,
      instagramApiStatus: settings.instagramApiStatus,
      razorpayStatus: settings.razorpayStatus,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };

    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }

    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'settings',
      action: 'Updated company settings',
      details: `Company: ${payload.companyName} · Currency: ${payload.currency}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- TEAM & ROLES ---

export async function updateUserRoleAndStatus(
  targetUid: string,
  role: UserRole,
  status: UserStatus,
  actor: UserProfile
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      role,
      status,
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'auth',
      action: `Updated user permissions for ${targetUid}`,
      details: `Role: ${role} · Status: ${status}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- NOTIFICATIONS ---

export async function createNotification(
  input: { recipientUid: string; title: string; message: string; severity: NotificationSeverity },
  actor: UserProfile
): Promise<void> {
  const id = makeSafeDocId('ntf');
  const path = `notifications/${id}`;
  try {
    await setDoc(doc(db, 'notifications', id), {
      recipientUid: sanitizeStr(input.recipientUid, FIELD_LIMITS.id),
      title: sanitizeStr(input.title, FIELD_LIMITS.notificationTitle),
      message: sanitizeStr(input.message, FIELD_LIMITS.notificationMessage),
      severity: input.severity,
      read: false,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      read: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- REAL-TIME SUBSCRIPTIONS (STRICTLY BOUNDED & ROLE-SCOPED) ---

export function subscribeLeads(onData: (rows: LeadRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'leads'), orderBy('createdAt', 'desc'), limit(QUERY_LIMIT));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LeadRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'leads')
  );
}

export function subscribeClients(role: UserRole, uid: string, onData: (rows: ClientRecord[]) => void): Unsubscribe {
  const q =
    role === 'ceo'
      ? query(collection(db, 'clients'), orderBy('createdAt', 'desc'), limit(QUERY_LIMIT))
      : query(collection(db, 'clients'), where('ownerUid', '==', uid), limit(QUERY_LIMIT));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClientRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'clients')
  );
}

export function subscribeProjects(role: UserRole, uid: string, onData: (rows: ProjectRecord[]) => void): Unsubscribe {
  let q;
  if (role === 'ceo' || role === 'operations') {
    q = query(collection(db, 'projects'), orderBy('createdAt', 'desc'), limit(QUERY_LIMIT));
  } else if (role === 'editor') {
    q = query(collection(db, 'projects'), where('editorUid', '==', uid), limit(QUERY_LIMIT));
  } else {
    q = query(collection(db, 'projects'), where('clientUid', '==', uid), limit(QUERY_LIMIT));
  }
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProjectRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'projects')
  );
}

export function subscribeAiAgents(onData: (rows: AiAgentRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'aiAgents'), limit(20));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AiAgentRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'aiAgents')
  );
}

export function subscribeActivityLogs(onData: (rows: ActivityLogRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLogRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'activityLogs')
  );
}

export function subscribeNotifications(role: UserRole, uid: string, onData: (rows: NotificationRecord[]) => void): Unsubscribe {
  const q =
    role === 'ceo'
      ? query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(30))
      : query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'notifications')
  );
}

export function subscribeCompanySettings(onData: (settings: CompanySettingsRecord | null) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'companySettings', 'general'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
      } else {
        onData({ id: snap.id, ...(snap.data() as Omit<CompanySettingsRecord, 'id'>) });
      }
    },
    (error) => handleFirestoreError(error, OperationType.GET, 'companySettings/general')
  );
}

export function subscribeInquiries(onData: (rows: InquiryRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'inquiries'), orderBy('createdAt', 'desc'), limit(QUERY_LIMIT));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InquiryRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'inquiries')
  );
}

export async function fetchAllUsers(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(QUERY_LIMIT)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export function subscribeAgentTasks(
  role: UserRole,
  uid: string,
  onData: (rows: AgentTaskRecord[]) => void
): Unsubscribe {
  const q =
    role === 'ceo'
      ? query(collection(db, 'agentTasks'), orderBy('createdAt', 'desc'), limit(50))
      : query(collection(db, 'agentTasks'), where('triggeredByUid', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AgentTaskRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'agentTasks')
  );
}

export function subscribeAgentApprovals(
  role: UserRole,
  uid: string,
  onData: (rows: AgentApprovalRecord[]) => void
): Unsubscribe {
  const q =
    role === 'ceo'
      ? query(collection(db, 'agentApprovals'), orderBy('createdAt', 'desc'), limit(50))
      : query(collection(db, 'agentApprovals'), where('requestedByUid', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AgentApprovalRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'agentApprovals')
  );
}

// --- INTERNET RESEARCH & TALENT ACQUISITION COLLECTIONS ---

export function subscribeResearchJobs(onData: (rows: ResearchJobRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'researchJobs'), orderBy('updatedAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ResearchJobRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'researchJobs')
  );
}

export function subscribeResearchSources(onData: (rows: ResearchSourceRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'researchSources'), orderBy('createdAt', 'desc'), limit(QUERY_LIMIT));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ResearchSourceRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'researchSources')
  );
}

export function subscribeProspectResearch(onData: (rows: ProspectResearchRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'prospectResearch'), orderBy('createdAt', 'desc'), limit(QUERY_LIMIT));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProspectResearchRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'prospectResearch')
  );
}

export function subscribeEditorCandidates(onData: (rows: EditorCandidateRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'editorCandidates'), orderBy('createdAt', 'desc'), limit(QUERY_LIMIT));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EditorCandidateRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'editorCandidates')
  );
}

export function subscribeEditorApplications(onData: (rows: EditorApplicationRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'editorApplications'), orderBy('createdAt', 'desc'), limit(QUERY_LIMIT));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EditorApplicationRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'editorApplications')
  );
}

export function subscribeRecruitmentActivities(
  onData: (rows: RecruitmentActivityRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'recruitmentActivities'), orderBy('createdAt', 'desc'), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RecruitmentActivityRecord, 'id'>) })));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'recruitmentActivities')
  );
}

export async function createScheduledResearchJob(
  input: {
    jobType: ResearchJobType;
    title: string;
    targetIndustry?: string;
    targetCountry?: string;
    requiredSkills?: string;
    budgetRange?: string;
    experienceLevel?: string;
    availabilityRequirement?: string;
    targetQuantity: number;
    scheduleCadence: ResearchScheduleCadence;
  },
  actor: UserProfile
): Promise<string> {
  const id = makeSafeDocId('rjob');
  const path = `researchJobs/${id}`;
  const now = new Date();
  const nextRun =
    input.scheduleCadence === 'daily'
      ? new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString()
      : input.scheduleCadence === 'weekly'
      ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
      : '';
  try {
    await setDoc(doc(db, 'researchJobs', id), {
      jobType: input.jobType,
      title: sanitizeStr(input.title, 140),
      targetIndustry: sanitizeStr(input.targetIndustry || '', 120),
      targetCountry: sanitizeStr(input.targetCountry || '', 80),
      requiredSkills: sanitizeStr(input.requiredSkills || '', 300),
      budgetRange: sanitizeStr(input.budgetRange || '', 100),
      experienceLevel: sanitizeStr(input.experienceLevel || '', 60),
      availabilityRequirement: sanitizeStr(input.availabilityRequirement || '', 100),
      targetQuantity: clampNum(Number(input.targetQuantity || 10), 1, 30),
      scheduleCadence: input.scheduleCadence,
      status: 'active' as ResearchJobStatus,
      providerUsed: '',
      queriesExecuted: '',
      lastRunAt: '',
      nextRunAt: nextRun,
      resultsFoundCount: 0,
      duplicatesSkippedCount: 0,
      lastSummary: 'Configured — awaiting execution',
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateResearchJobSchedule(
  jobId: string,
  updates: {
    status?: ResearchJobStatus;
    scheduleCadence?: ResearchScheduleCadence;
    nextRunAt?: string;
  }
): Promise<void> {
  const path = `researchJobs/${jobId}`;
  try {
    await updateDoc(doc(db, 'researchJobs', jobId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteResearchJob(jobId: string): Promise<void> {
  const path = `researchJobs/${jobId}`;
  try {
    await deleteDoc(doc(db, 'researchJobs', jobId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateProspectResearchRecord(
  prospectId: string,
  updates: {
    researchStatus?: ProspectResearchStatus;
    promotedLeadId?: string;
    publicContactEmail?: string;
    contactVerificationStatus?: 'verified_public' | 'unverified' | 'unavailable';
    draftEmailSubject?: string;
    draftEmailBody?: string;
    draftInstagramDm?: string;
  }
): Promise<void> {
  const path = `prospectResearch/${prospectId}`;
  try {
    await updateDoc(doc(db, 'prospectResearch', prospectId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function promoteProspectToLeadsCrm(
  prospect: ProspectResearchRecord,
  actor: UserProfile
): Promise<string> {
  const igMatch = prospect.publicSocialLinks.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s,;|]+/i);
  const leadId = await createLead(
    {
      brandName: prospect.businessName,
      website: prospect.website || prospect.sourceUrl,
      instagramUrl: igMatch ? igMatch[0] : '',
      businessEmail: prospect.publicContactEmail,
      industry: prospect.industry || 'Digital Brand',
      contactName: '',
      leadScore: clampNum(prospect.score, 0, 100),
      researchNotes: sanitizeStr(
        `Source: ${prospect.sourceUrl}\nContact Status: ${prospect.contactVerificationStatus}\nConfidence: ${prospect.confidenceLevel}\nEvidence: ${prospect.evidenceSummary}\nOpportunities: ${prospect.contentOpportunities}\nSuitability: ${prospect.suitabilityReason}`,
        FIELD_LIMITS.researchNotes
      ),
      outreachStatus: prospect.draftEmailBody ? 'MESSAGE READY' : 'QUALIFIED',
      outreachChannel: prospect.publicContactEmail
        ? igMatch
          ? 'both'
          : 'email'
        : igMatch
        ? 'instagram'
        : 'none',
      draftEmailSubject: prospect.draftEmailSubject,
      draftEmailBody: prospect.draftEmailBody,
      draftInstagramDm: prospect.draftInstagramDm,
      unsubscribed: false,
      lastContactDate: '',
      nextFollowUpDate: '',
    },
    actor
  );

  await updateProspectResearchRecord(prospect.id, {
    researchStatus: 'promoted_to_crm',
    promotedLeadId: leadId,
  });

  return leadId;
}

export async function queueCeoApprovalRequest(params: {
  agentSlug: AiAgentSlug;
  actionType: AgentApprovalActionType;
  title: string;
  summary: string;
  targetCollection: AgentApprovalRecord['targetCollection'];
  targetId: string;
  payloadPreview: string;
  actor: UserProfile;
}): Promise<string> {
  const approvalId = makeSafeDocId('apr');
  const path = `agentApprovals/${approvalId}`;
  try {
    await setDoc(doc(db, 'agentApprovals', approvalId), {
      agentSlug: params.agentSlug,
      actionType: params.actionType,
      title: sanitizeStr(params.title, 160),
      summary: sanitizeStr(params.summary, 1500),
      targetCollection: params.targetCollection,
      targetId: sanitizeStr(params.targetId, 128),
      payloadPreview: sanitizeStr(params.payloadPreview, 3000),
      status: 'pending',
      decisionNote: '',
      requestedByUid: params.actor.uid,
      decidedByUid: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return approvalId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function logRecruitmentActivity(params: {
  candidateId?: string;
  applicationId?: string;
  actor: UserProfile;
  eventType: RecruitmentEventType;
  summary: string;
  sourceUrl?: string;
}): Promise<void> {
  const id = makeSafeDocId('ract');
  const path = `recruitmentActivities/${id}`;
  try {
    await setDoc(doc(db, 'recruitmentActivities', id), {
      candidateId: sanitizeStr(params.candidateId || '', 128),
      applicationId: sanitizeStr(params.applicationId || '', 128),
      actorUid: params.actor.uid,
      actorName: sanitizeStr(params.actor.displayName || 'CEO', 120),
      actorRole: params.actor.role,
      eventType: params.eventType,
      summary: sanitizeStr(params.summary, 500),
      sourceUrl: sanitizeStr(params.sourceUrl || '', 600),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEditorCandidateRecord(
  candidateId: string,
  updates: {
    researchStatus?: EditorCandidateStatus;
    publicContact?: string;
    contactVerificationStatus?: 'verified_public' | 'unverified' | 'unavailable';
    availability?: string;
    expectedRate?: string;
    recruitmentInviteDraft?: string;
    comparisonNotes?: string;
  },
  actor?: UserProfile,
  activitySummary?: string
): Promise<void> {
  const path = `editorCandidates/${candidateId}`;
  try {
    await updateDoc(doc(db, 'editorCandidates', candidateId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    if (actor && activitySummary) {
      const eventType: RecruitmentEventType =
        updates.researchStatus === 'shortlisted'
          ? 'shortlisted'
          : updates.researchStatus === 'test_edit'
          ? 'test_edit'
          : updates.researchStatus === 'interview'
          ? 'interview'
          : updates.researchStatus === 'approval_queued'
          ? 'approval_queued'
          : updates.researchStatus === 'rejected'
          ? 'rejected'
          : 'invite_drafted';
      await logRecruitmentActivity({
        candidateId,
        actor,
        eventType,
        summary: activitySummary,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitEditorApplication(input: {
  candidateId?: string;
  fullName: string;
  email: string;
  portfolioUrl: string;
  showreelUrl?: string;
  softwareSkills: string;
  editingStyles: string;
  yearsExperience: number;
  availabilityHoursPerWeek: number;
  expectedRate: string;
  timezone?: string;
  notes?: string;
}): Promise<string> {
  const id = makeSafeDocId('eapp');
  const path = `editorApplications/${id}`;
  try {
    await setDoc(doc(db, 'editorApplications', id), {
      candidateId: sanitizeStr(input.candidateId || '', 128),
      fullName: sanitizeStr(input.fullName, 120),
      email: sanitizeStr(input.email, 200),
      portfolioUrl: sanitizeStr(input.portfolioUrl, 400),
      showreelUrl: sanitizeStr(input.showreelUrl || '', 400),
      softwareSkills: sanitizeStr(input.softwareSkills, 400),
      editingStyles: sanitizeStr(input.editingStyles, 400),
      yearsExperience: clampNum(Number(input.yearsExperience || 0), 0, 60),
      availabilityHoursPerWeek: clampNum(Number(input.availabilityHoursPerWeek || 10), 1, 100),
      expectedRate: sanitizeStr(input.expectedRate, 100),
      timezone: sanitizeStr(input.timezone || '', 80),
      notes: sanitizeStr(input.notes || '', 2000),
      stage: 'submitted' as EditorApplicationStage,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEditorApplicationStage(
  applicationId: string,
  stage: EditorApplicationStage,
  notes: string,
  actor: UserProfile
): Promise<void> {
  const path = `editorApplications/${applicationId}`;
  try {
    await updateDoc(doc(db, 'editorApplications', applicationId), {
      stage,
      notes: sanitizeStr(notes, 2000),
      updatedAt: serverTimestamp(),
    });
    await logRecruitmentActivity({
      applicationId,
      actor,
      eventType:
        stage === 'test_edit'
          ? 'test_edit'
          : stage === 'interview'
          ? 'interview'
          : stage === 'recommended'
          ? 'approval_queued'
          : stage === 'hired'
          ? 'approved'
          : stage === 'rejected'
          ? 'rejected'
          : 'application_received',
      summary: `Updated editor application ${applicationId} stage to ${stage}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- UNIFIED OUTREACH WORKSPACE (GMAIL & INSTAGRAM) ---

export function subscribeOutreachMessages(
  onData: (rows: OutreachMessageRecord[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'outreachMessages'),
    orderBy('updatedAt', 'desc'),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OutreachMessageRecord, 'id'>) }));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'outreachMessages');
    }
  );
}

export interface CreateOutreachMessageInput {
  id?: string;
  channel: OutreachMessageChannel;
  direction: OutreachMessageDirection;
  status: OutreachMessageStatus;
  threadId?: string;
  providerMessageId?: string;
  fromAddress: string;
  toAddress: string;
  recipientName?: string;
  subject?: string;
  body: string;
  linkedEntityType?: OutreachLinkedEntityType;
  linkedEntityId?: string;
  linkedEntityLabel?: string;
  approvalStatus?: OutreachApprovalStatus;
  approvedByUid?: string;
  idempotencyKey?: string;
  aiGenerated?: boolean;
  followUpDueDate?: string;
  windowExpiresAt?: string;
  errorMessage?: string;
  sentOrReceivedAt?: string;
}

export async function createOutreachMessage(
  input: CreateOutreachMessageInput,
  actor: UserProfile
): Promise<string> {
  const safeId =
    input.id && /^[a-zA-Z0-9_-]{1,128}$/.test(input.id)
      ? input.id
      : makeSafeDocId(input.channel === 'instagram' ? 'igmsg' : 'emmsg');
  const path = `outreachMessages/${safeId}`;
  const approvedBy =
    input.approvedByUid && /^[a-zA-Z0-9_-]{1,128}$/.test(input.approvedByUid)
      ? input.approvedByUid
      : 'none';

  try {
    await setDoc(doc(db, 'outreachMessages', safeId), {
      channel: input.channel,
      direction: input.direction,
      status: input.status,
      threadId: sanitizeStr(input.threadId || safeId, 160),
      providerMessageId: sanitizeStr(input.providerMessageId || '', 200),
      fromAddress: sanitizeStr(input.fromAddress || '', 200),
      toAddress: sanitizeStr(input.toAddress || '', 200),
      recipientName: sanitizeStr(input.recipientName || '', 140),
      subject: sanitizeStr(input.subject || '', 240),
      body: sanitizeStr(input.body || '', 4000),
      linkedEntityType: input.linkedEntityType || 'none',
      linkedEntityId: sanitizeStr(input.linkedEntityId || '', 128),
      linkedEntityLabel: sanitizeStr(input.linkedEntityLabel || '', 160),
      approvalStatus: input.approvalStatus || 'pending',
      approvedByUid: approvedBy,
      idempotencyKey: sanitizeStr(input.idempotencyKey || makeSafeDocId('idem'), 128),
      aiGenerated: Boolean(input.aiGenerated),
      followUpDueDate: sanitizeStr(input.followUpDueDate || '', 40),
      windowExpiresAt: sanitizeStr(input.windowExpiresAt || '', 40),
      errorMessage: sanitizeStr(input.errorMessage || '', 500),
      sentOrReceivedAt: sanitizeStr(input.sentOrReceivedAt || new Date().toISOString(), 40),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOutreachMessage(
  messageId: string,
  updates: Partial<{
    status: OutreachMessageStatus;
    threadId: string;
    providerMessageId: string;
    toAddress: string;
    recipientName: string;
    subject: string;
    body: string;
    linkedEntityType: OutreachLinkedEntityType;
    linkedEntityId: string;
    linkedEntityLabel: string;
    approvalStatus: OutreachApprovalStatus;
    approvedByUid: string;
    followUpDueDate: string;
    windowExpiresAt: string;
    errorMessage: string;
    sentOrReceivedAt: string;
  }>
): Promise<void> {
  const path = `outreachMessages/${messageId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.threadId !== undefined) payload.threadId = sanitizeStr(updates.threadId, 160);
  if (updates.providerMessageId !== undefined) payload.providerMessageId = sanitizeStr(updates.providerMessageId, 200);
  if (updates.toAddress !== undefined) payload.toAddress = sanitizeStr(updates.toAddress, 200);
  if (updates.recipientName !== undefined) payload.recipientName = sanitizeStr(updates.recipientName, 140);
  if (updates.subject !== undefined) payload.subject = sanitizeStr(updates.subject, 240);
  if (updates.body !== undefined) payload.body = sanitizeStr(updates.body, 4000);
  if (updates.linkedEntityType !== undefined) payload.linkedEntityType = updates.linkedEntityType;
  if (updates.linkedEntityId !== undefined) payload.linkedEntityId = sanitizeStr(updates.linkedEntityId, 128);
  if (updates.linkedEntityLabel !== undefined) payload.linkedEntityLabel = sanitizeStr(updates.linkedEntityLabel, 160);
  if (updates.approvalStatus !== undefined) payload.approvalStatus = updates.approvalStatus;
  if (updates.approvedByUid !== undefined) payload.approvedByUid = sanitizeStr(updates.approvedByUid || 'none', 128);
  if (updates.followUpDueDate !== undefined) payload.followUpDueDate = sanitizeStr(updates.followUpDueDate, 40);
  if (updates.windowExpiresAt !== undefined) payload.windowExpiresAt = sanitizeStr(updates.windowExpiresAt, 40);
  if (updates.errorMessage !== undefined) payload.errorMessage = sanitizeStr(updates.errorMessage, 500);
  if (updates.sentOrReceivedAt !== undefined) payload.sentOrReceivedAt = sanitizeStr(updates.sentOrReceivedAt, 40);

  try {
    await updateDoc(doc(db, 'outreachMessages', messageId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOutreachMessage(messageId: string): Promise<void> {
  const path = `outreachMessages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'outreachMessages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- SUPPRESSION / UNSUBSCRIBE LIST ---

export function subscribeSuppressionList(
  onData: (rows: SuppressionEntryRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'suppressionList'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SuppressionEntryRecord, 'id'>),
      }));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'suppressionList');
    }
  );
}

export async function addSuppressionEntry(
  input: {
    channel: SuppressionChannel;
    identifier: string;
    reason: SuppressionReason;
    notes?: string;
  },
  actor: UserProfile
): Promise<string> {
  const normalized = sanitizeStr(input.identifier, 200).toLowerCase();
  const id = makeSafeDocId('sup');
  const path = `suppressionList/${id}`;
  try {
    await setDoc(doc(db, 'suppressionList', id), {
      channel: input.channel,
      identifier: normalized,
      reason: input.reason,
      notes: sanitizeStr(input.notes || '', 400),
      addedByUid: actor.uid,
      createdAt: serverTimestamp(),
    });
    await logActivity({
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
      category: 'settings',
      action: `Added ${normalized} to suppression list`,
      details: `Channel: ${input.channel} · Reason: ${input.reason}`,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeSuppressionEntry(suppressionId: string): Promise<void> {
  const path = `suppressionList/${suppressionId}`;
  try {
    await deleteDoc(doc(db, 'suppressionList', suppressionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- MANUAL AUTOMATION CONTROLS & AUDIT RUNS ---

export function subscribeAutomationControls(
  onData: (rows: AutomationControlRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'automationControls'), limit(10));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AutomationControlRecord, 'id'>),
        }))
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'automationControls');
    }
  );
}

export function subscribeAutomationRuns(
  onData: (rows: AutomationRunRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'automationRuns'), orderBy('createdAt', 'desc'), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AutomationRunRecord, 'id'>),
        }))
      );
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'automationRuns');
    }
  );
}



