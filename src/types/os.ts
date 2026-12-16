import { Timestamp } from 'firebase/firestore';

export type UserRole = 'ceo' | 'operations' | 'editor' | 'client';
export type UserStatus = 'active' | 'invited' | 'suspended';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  companyName: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export const LEAD_STAGES = [
  'NEW',
  'RESEARCHED',
  'QUALIFIED',
  'MESSAGE READY',
  'APPROVED',
  'CONTACTED',
  'REPLIED',
  'INTERESTED',
  'CONVERTED',
  'NOT INTERESTED',
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number];
export type OutreachChannel = 'none' | 'email' | 'instagram' | 'both';

export interface LeadRecord {
  id: string;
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
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export const CLIENT_SERVICES = [
  'Video Editing',
  'Short-Form Content',
  'Long-Form Video',
  'Graphic Design',
  'Content Repurposing',
  'Full Retainer',
] as const;

export type ClientService = (typeof CLIENT_SERVICES)[number];
export type ClientStatus = 'onboarding' | 'active' | 'paused' | 'completed' | 'archived';

export interface ClientRecord {
  id: string;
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
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export const PROJECT_SERVICES = [
  'Video Editing',
  'Short-Form Content',
  'Long-Form Video',
  'Graphic Design',
  'Content Repurposing',
] as const;

export type ProjectService = (typeof PROJECT_SERVICES)[number];

export const PROJECT_STATUSES = [
  'NEW',
  'PAYMENT PENDING',
  'READY FOR ASSIGNMENT',
  'ASSIGNED',
  'IN PROGRESS',
  'SUBMITTED',
  'QUALITY CHECK',
  'REVISION REQUIRED',
  'PREVIEW SENT',
  'CLIENT APPROVAL',
  'COMPLETED',
  'CANCELLED',
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type PaymentStatus = 'unpaid' | 'pending' | 'paid';

export interface ProjectRecord {
  id: string;
  projectCode: string;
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
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type AiAgentSlug =
  | 'sales'
  | 'client_management'
  | 'editor_hiring'
  | 'project_management'
  | 'notifications'
  | 'ceo_assistant';

export type AiAgentStatus = 'active' | 'paused' | 'disconnected';
export type IntegrationState = 'stage1_manual_queue' | 'disconnected' | 'connected';

export interface AiAgentRecord {
  id: string;
  name: string;
  slug: AiAgentSlug;
  status: AiAgentStatus;
  integrationState: IntegrationState;
  description: string;
  tasksCompleted: number;
  lastActionSummary: string;
  updatedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type ActivityCategory = 'lead' | 'client' | 'project' | 'agent' | 'settings' | 'auth' | 'finance';

export interface ActivityLogRecord {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  category: ActivityCategory;
  action: string;
  details: string;
  createdAt?: Timestamp | null;
}

export type NotificationSeverity = 'info' | 'warning' | 'urgent';

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  read: boolean;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type WatermarkPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center';
export type CurrencyCode = 'USD' | 'INR' | 'EUR' | 'GBP';

export interface CompanySettingsRecord {
  id: string;
  companyName: string;
  companyEmail: string;
  watermarkText: string;
  watermarkPosition: WatermarkPosition;
  watermarkOpacity: number;
  watermarkSize: number;
  defaultRevisionLimit: number;
  defaultTurnaroundDays: number;
  monthlyOperatingExpenses: number;
  currency: CurrencyCode;
  emailProviderStatus: 'disconnected' | 'configured';
  instagramApiStatus: 'disconnected' | 'configured';
  razorpayStatus: 'disconnected' | 'test_mode' | 'live';
  updatedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type InquiryType = 'contact' | 'project_quote' | 'career_application';
export type InquiryStatus = 'new' | 'reviewed' | 'converted' | 'archived';

export interface InquiryRecord {
  id: string;
  inquiryType: InquiryType;
  fullName: string;
  email: string;
  companyOrPortfolio: string;
  serviceOrRole: string;
  message: string;
  status: InquiryStatus;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type AgentTaskStatus = 'completed' | 'failed' | 'blocked_paused' | 'awaiting_approval';

export interface AgentTaskRecord {
  id: string;
  agentSlug: AiAgentSlug;
  actionType: string;
  status: AgentTaskStatus;
  inputSummary: string;
  outputSummary: string;
  modelUsed: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  attempts: number;
  errorMessage: string;
  triggeredByUid: string;
  triggeredByRole: UserRole;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type AgentApprovalActionType =
  | 'send_email_outreach'
  | 'send_instagram_dm'
  | 'approve_editor_hire'
  | 'assign_editor'
  | 'create_client_quote'
  | 'release_editor_payout'
  | 'release_final_files'
  | 'send_notification_alert';

export type AgentApprovalStatus = 'pending' | 'approved' | 'rejected' | 'executed';

export interface AgentApprovalRecord {
  id: string;
  agentSlug: AiAgentSlug;
  actionType: AgentApprovalActionType;
  title: string;
  summary: string;
  targetCollection:
    | 'leads'
    | 'clients'
    | 'projects'
    | 'inquiries'
    | 'notifications'
    | 'users'
    | 'prospectResearch'
    | 'editorCandidates'
    | 'editorApplications'
    | 'outreachMessages';
  targetId: string;
  payloadPreview: string;
  status: AgentApprovalStatus;
  decisionNote: string;
  requestedByUid: string;
  decidedByUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type ResearchJobType = 'client_discovery' | 'editor_recruitment';
export type ResearchScheduleCadence = 'manual' | 'daily' | 'weekly';
export type ResearchJobStatus = 'active' | 'paused' | 'running' | 'completed' | 'failed';
export type SearchProviderId =
  | 'tavily_free'
  | 'firecrawl_keyless'
  | 'public_open_index'
  | 'gemini_google_search';
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ContactVerificationStatus = 'verified_public' | 'unverified' | 'unavailable';

export interface ResearchJobRecord {
  id: string;
  jobType: ResearchJobType;
  title: string;
  targetIndustry: string;
  targetCountry: string;
  requiredSkills: string;
  budgetRange: string;
  experienceLevel: string;
  availabilityRequirement: string;
  targetQuantity: number;
  scheduleCadence: ResearchScheduleCadence;
  status: ResearchJobStatus;
  providerUsed: string;
  queriesExecuted: string;
  lastRunAt: string;
  nextRunAt: string;
  resultsFoundCount: number;
  duplicatesSkippedCount: number;
  lastSummary: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ResearchSourceRecord {
  id: string;
  jobId: string;
  jobType: ResearchJobType;
  queryUsed: string;
  provider: SearchProviderId;
  sourceUrl: string;
  domain: string;
  title: string;
  snippet: string;
  publishedDate: string;
  fetchedAt: string;
  createdBy: string;
  createdAt?: Timestamp | null;
}

export type ProspectResearchStatus =
  | 'new'
  | 'reviewed'
  | 'promoted_to_crm'
  | 'approval_queued'
  | 'archived';

export interface ProspectResearchRecord {
  id: string;
  jobId: string;
  businessName: string;
  website: string;
  normalizedDomain: string;
  industry: string;
  country: string;
  publicSocialLinks: string;
  contentOpportunities: string;
  publicContactEmail: string;
  contactVerificationStatus: ContactVerificationStatus;
  score: number;
  scoreCriteriaBreakdown: string;
  suitabilityReason: string;
  missingInformation: string;
  draftEmailSubject: string;
  draftEmailBody: string;
  draftInstagramDm: string;
  sourceUrl: string;
  evidenceSummary: string;
  confidenceLevel: ConfidenceLevel;
  aiAssessment: string;
  researchStatus: ProspectResearchStatus;
  promotedLeadId: string;
  researchedAt: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type EditorCandidateStatus =
  | 'discovered'
  | 'shortlisted'
  | 'invited'
  | 'applied'
  | 'interview'
  | 'test_edit'
  | 'approval_queued'
  | 'approved_for_hire'
  | 'rejected';

export interface EditorCandidateRecord {
  id: string;
  jobId: string;
  fullName: string;
  portfolioUrl: string;
  normalizedPortfolioKey: string;
  sourcePlatform: string;
  publicContact: string;
  contactVerificationStatus: ContactVerificationStatus;
  verifiedSkills: string;
  editingStyles: string;
  experienceLevel: string;
  availability: string;
  expectedRate: string;
  score: number;
  evaluationCriteria: string;
  comparisonNotes: string;
  recruitmentInviteDraft: string;
  sourceUrl: string;
  evidenceSummary: string;
  confidenceLevel: ConfidenceLevel;
  aiAssessment: string;
  researchStatus: EditorCandidateStatus;
  researchedAt: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type EditorApplicationStage =
  | 'submitted'
  | 'screening'
  | 'test_edit'
  | 'interview'
  | 'recommended'
  | 'hired'
  | 'rejected';

export interface EditorApplicationRecord {
  id: string;
  candidateId: string;
  fullName: string;
  email: string;
  portfolioUrl: string;
  showreelUrl: string;
  softwareSkills: string;
  editingStyles: string;
  yearsExperience: number;
  availabilityHoursPerWeek: number;
  expectedRate: string;
  timezone: string;
  notes: string;
  stage: EditorApplicationStage;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type RecruitmentEventType =
  | 'discovery'
  | 'shortlisted'
  | 'invite_drafted'
  | 'application_received'
  | 'test_edit'
  | 'interview'
  | 'approval_queued'
  | 'approved'
  | 'rejected';

export interface RecruitmentActivityRecord {
  id: string;
  candidateId: string;
  applicationId: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  eventType: RecruitmentEventType;
  summary: string;
  sourceUrl: string;
  createdAt?: Timestamp | null;
}

export type DetailedConnectionStatus =
  | 'NOT_CONNECTED'
  | 'AUTHORIZATION_REQUIRED'
  | 'CONNECTED'
  | 'ERROR'
  | 'DISCONNECTED';

export interface ExternalIntegrationStatusItem {
  id: 'gemini' | 'tavily_free' | 'firecrawl_keyless' | 'email' | 'instagram' | 'ffmpeg' | 'razorpay';
  name: string;
  status: DetailedConnectionStatus | 'BINARY_ONLY_UNCONFIGURED';
  provider: string;
  details: string;
  requiredEnvVars: string[];
  accountLabel?: string | null;
  verifiedAt?: string | null;
  lastError?: string | null;
}

export interface GmailConnectionSummary {
  status: DetailedConnectionStatus;
  expectedEmail: string;
  connectedEmail: string | null;
  verifiedAt: string | null;
  messagesTotal: number | null;
  threadsTotal: number | null;
  lastError: string | null;
  freeTierNote: string;
}

export interface InstagramConnectionSummary {
  status: DetailedConnectionStatus;
  expectedHandle?: string;
  igBusinessId: string | null;
  pageId: string | null;
  username: string | null;
  accountName: string | null;
  source: 'oauth' | 'env_secret' | 'none';
  oauthConfigured: boolean;
  webhookVerifyConfigured: boolean;
  webhookSignatureConfigured: boolean;
  callbackUrl: string;
  webhookUrl: string;
  verifiedAt: string | null;
  lastError: string | null;
  freeTierNote: string;
  appReviewNote: string;
}

export type OutreachMessageChannel = 'email' | 'instagram';
export type OutreachMessageDirection = 'outbound' | 'inbound';
export type OutreachMessageStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'sent'
  | 'delivered'
  | 'replied'
  | 'failed'
  | 'received'
  | 'suppressed';
export type OutreachLinkedEntityType =
  | 'none'
  | 'lead'
  | 'client'
  | 'editor_candidate'
  | 'editor_application';
export type OutreachApprovalStatus = 'not_required' | 'pending' | 'approved' | 'rejected';

export interface OutreachMessageRecord {
  id: string;
  channel: OutreachMessageChannel;
  direction: OutreachMessageDirection;
  status: OutreachMessageStatus;
  threadId: string;
  providerMessageId: string;
  fromAddress: string;
  toAddress: string;
  recipientName: string;
  subject: string;
  body: string;
  linkedEntityType: OutreachLinkedEntityType;
  linkedEntityId: string;
  linkedEntityLabel: string;
  approvalStatus: OutreachApprovalStatus;
  approvedByUid: string;
  idempotencyKey: string;
  aiGenerated: boolean;
  followUpDueDate: string;
  windowExpiresAt: string;
  errorMessage: string;
  sentOrReceivedAt: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type SuppressionChannel = 'email' | 'instagram' | 'all';
export type SuppressionReason =
  | 'unsubscribe_reply'
  | 'manual_ceo'
  | 'bounce'
  | 'platform_restriction';

export interface SuppressionEntryRecord {
  id: string;
  channel: SuppressionChannel;
  identifier: string;
  reason: SuppressionReason;
  notes: string;
  addedByUid: string;
  createdAt?: Timestamp | null;
}

export type AutomationModuleKey =
  | 'leads'
  | 'hiring'
  | 'client_communication'
  | 'project_management';

export type AutomationState = 'OFF' | 'STARTING' | 'RUNNING';

export interface AutomationControlRecord {
  id: string;
  moduleKey: AutomationModuleKey;
  status: AutomationState;
  enabled: boolean;
  autoSendGmail: boolean;
  allowInstagramReplies: boolean;
  dailyResearchLimit: number;
  dailyOutreachLimit: number;
  minQualifyScore: number;
  intervalMinutes: number;
  targetIndustry: string;
  targetCountry: string;
  requiredSkills: string;
  lastRunAt: string;
  nextRunAt: string;
  lastSummary: string;
  lastError: string;
  leadsDiscovered: number;
  qualifiedLeadsAdded: number;
  outreachSent: number;
  repliesReceived: number;
  editorsDiscovered: number;
  applicationsReceived: number;
  failedTasksCount: number;
  updatedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AutomationRunRecord {
  id: string;
  moduleKey: AutomationModuleKey;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  trigger: 'manual_start' | 'scheduled_tick' | 'manual_stop' | 'stop_all';
  summary: string;
  errorMessage: string;
  metricsJson: string;
  startedAt: string;
  finishedAt: string;
  triggeredByUid: string;
  createdAt?: Timestamp | null;
}

export type PublicPage = 'home' | 'about' | 'services' | 'portfolio' | 'careers' | 'contact' | 'login';

export type OsTab =
  | 'dashboard'
  | 'automation'
  | 'outreach'
  | 'studio_tools'
  | 'client_discovery'
  | 'leads'
  | 'clients'
  | 'projects'
  | 'editor_recruitment'
  | 'inquiries'
  | 'agents'
  | 'team'
  | 'settings';

export const BLUEPRINT_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const FIELD_LIMITS = {
  id: 128,
  email: 200,
  displayName: 120,
  companyName: 120,
  brandName: 140,
  url: 300,
  industry: 100,
  contactName: 120,
  researchNotes: 2000,
  emailSubject: 200,
  emailBody: 3000,
  instagramDm: 1500,
  dateStr: 40,
  clientName: 120,
  company: 140,
  videoDuration: 80,
  editingRequirements: 2000,
  projectRequirements: 3000,
  referenceLinks: 1000,
  projectCode: 40,
  projectTitle: 160,
  agentName: 100,
  agentDescription: 500,
  lastActionSummary: 300,
  actionText: 200,
  detailsText: 500,
  notificationTitle: 140,
  notificationMessage: 500,
  watermarkText: 80,
  inquiryMessage: 2000,
} as const;

export function sanitizeStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function clampNum(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function makeSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  const id = `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
  return id.slice(0, FIELD_LIMITS.id);
}

export function formatCurrency(amount: number, currency: CurrencyCode = 'USD'): string {
  const symbols: Record<CurrencyCode, string> = {
    USD: '$',
    INR: '₹',
    EUR: '€',
    GBP: '£',
  };
  return `${symbols[currency]}${amount.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}
