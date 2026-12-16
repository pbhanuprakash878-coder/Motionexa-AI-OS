import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { AiAgentSlug, ExternalIntegrationStatusItem } from '../types/os';

export interface AgentErrorDiagnostic {
  timestamp?: string;
  requestId?: string;
  taskId?: string | null;
  uid?: string;
  detectedRole?: string;
  agentSlug?: string | null;
  agentName?: string | null;
  operation?: string;
  collection?: string | null;
  docId?: string | null;
  errorCode?: string | null;
  httpStatus?: number | null;
  message?: string;
}

export class AgentApiError extends Error {
  readonly diagnostic?: AgentErrorDiagnostic;

  constructor(message: string, diagnostic?: AgentErrorDiagnostic) {
    super(message);
    this.name = 'AgentApiError';
    this.diagnostic = diagnostic;
  }
}

export interface ClientMutation {
  op: 'set' | 'update';
  collection: string;
  docId: string;
  data: Record<string, unknown>;
  serverTimeFields: string[];
}

export interface WorkspaceContextInput {
  agentControl?: {
    status?: string;
    tasksCompleted?: number;
  };
  leads?: Array<Record<string, unknown> & { id: string }>;
  clients?: Array<Record<string, unknown> & { id: string }>;
  projects?: Array<Record<string, unknown> & { id: string }>;
  inquiries?: Array<Record<string, unknown> & { id: string }>;
  approvals?: Array<Record<string, unknown> & { id: string }>;
  settings?: Record<string, unknown> | null;
  editors?: Array<{ uid: string; displayName: string; role?: string; status?: string }>;
}

const SAFE_DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const ALLOWED_MUTATION_COLLECTIONS = new Set([
  'leads',
  'clients',
  'projects',
  'aiAgents',
  'activityLogs',
  'notifications',
  'inquiries',
  'agentTasks',
  'agentApprovals',
  'researchJobs',
  'researchSources',
  'prospectResearch',
  'editorCandidates',
  'editorApplications',
  'recruitmentActivities',
  'outreachMessages',
  'suppressionList',
  'automationControls',
  'automationRuns',
]);

function createReplayNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

export async function getBearerHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new AgentApiError(
      'You must be signed in to communicate with the Motionexa OS backend.',
      {
        uid: 'unauthenticated',
        detectedRole: 'none',
        operation: 'AUTH_TOKEN_FETCH',
        errorCode: 'UNAUTHENTICATED',
      }
    );
  }
  const idToken = await user.getIdToken();
  return {
    Authorization: `Bearer ${idToken}`,
    'Content-Type': 'application/json',
  };
}

export async function getReplayProtectedHeaders(): Promise<Record<string, string>> {
  const base = await getBearerHeaders();
  return {
    ...base,
    'X-Request-Nonce': createReplayNonce(),
    'X-Request-Timestamp': String(Date.now()),
  };
}

export async function commitClientMutations(
  mutations: ClientMutation[],
  meta: {
    requestId?: string;
    taskId?: string;
    detectedRole?: string;
    agentSlug?: string;
    agentName?: string;
  }
): Promise<void> {
  for (const mutation of mutations) {
    if (!ALLOWED_MUTATION_COLLECTIONS.has(mutation.collection)) {
      throw new AgentApiError(
        `Blocked mutation targeting disallowed collection "${mutation.collection}".`,
        {
          requestId: meta.requestId,
          taskId: meta.taskId || null,
          uid: auth.currentUser?.uid || 'unauthenticated',
          collection: mutation.collection,
          errorCode: 'DISALLOWED_COLLECTION',
        }
      );
    }
    if (!SAFE_DOC_ID_REGEX.test(mutation.docId)) {
      throw new AgentApiError(
        `Blocked mutation with invalid document ID "${mutation.docId}".`,
        {
          requestId: meta.requestId,
          taskId: meta.taskId || null,
          uid: auth.currentUser?.uid || 'unauthenticated',
          collection: mutation.collection,
          docId: mutation.docId,
          errorCode: 'INVALID_DOCUMENT_ID',
        }
      );
    }

    const payload: Record<string, unknown> = { ...mutation.data };
    for (const field of mutation.serverTimeFields || []) {
      payload[field] = serverTimestamp();
    }

    try {
      const ref = doc(db, mutation.collection, mutation.docId);
      if (mutation.op === 'set') {
        await setDoc(ref, payload);
      } else {
        await updateDoc(ref, payload);
      }
    } catch (err) {
      const firebaseCode =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || 'FIRESTORE_CLIENT_ERROR')
          : 'FIRESTORE_CLIENT_ERROR';
      const errMessage = err instanceof Error ? err.message : 'Firestore write failed.';
      const diagnostic: AgentErrorDiagnostic = {
        timestamp: new Date().toISOString(),
        requestId: meta.requestId,
        taskId: meta.taskId || null,
        uid: auth.currentUser?.uid || 'unauthenticated',
        detectedRole: meta.detectedRole || 'unknown',
        agentSlug: meta.agentSlug || null,
        agentName: meta.agentName || null,
        operation: mutation.op === 'set' ? 'CLIENT_SDK_CREATE' : 'CLIENT_SDK_UPDATE',
        collection: mutation.collection,
        docId: mutation.docId,
        errorCode: firebaseCode,
        message: errMessage,
      };
      console.error('[MOTIONEXA_FIRESTORE_COMMIT_ERROR]', JSON.stringify(diagnostic));
      throw new AgentApiError(
        `Firestore ${mutation.op.toUpperCase()} failed on ${mutation.collection}/${mutation.docId}: ${errMessage}`,
        diagnostic
      );
    }
  }
}

export async function syncAgentControlStatesApi(
  states: Record<string, string>
): Promise<void> {
  const headers = await getBearerHeaders();
  await fetch('/api/agents/control/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({ states }),
  }).catch(() => {
    // Non-blocking best-effort sync
  });
}

export interface RunAgentResponse {
  requestId?: string;
  taskId: string;
  agentSlug: AiAgentSlug;
  agentName: string;
  action: string;
  detectedRole?: string;
  persistenceMode?: 'server' | 'client_sdk_commit';
  status: 'completed' | 'awaiting_approval';
  inputSummary: string;
  outputSummary: string;
  structuredResult: Record<string, unknown>;
  createdApprovalIds: string[];
  modelUsed: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  attempts: number;
}

export async function runAiAgent(
  slug: AiAgentSlug,
  action: string | undefined,
  payload: Record<string, unknown>,
  workspaceContext?: WorkspaceContextInput
): Promise<RunAgentResponse> {
  const headers = await getReplayProtectedHeaders();
  const res = await fetch(`/api/agents/${encodeURIComponent(slug)}/run`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, payload, workspaceContext }),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const mutations = Array.isArray(data.clientMutations)
    ? (data.clientMutations as ClientMutation[])
    : [];

  if (!res.ok) {
    // Best-effort commit of audit log (e.g. blocked_paused or failed task) without masking the primary error
    if (mutations.length > 0) {
      await commitClientMutations(mutations, {
        requestId: String(data.requestId || ''),
        taskId: String(data.taskId || ''),
        detectedRole: String((data.diagnostic as AgentErrorDiagnostic | undefined)?.detectedRole || ''),
        agentSlug: slug,
      }).catch(() => {});
    }
    const diagnostic = data.diagnostic as AgentErrorDiagnostic | undefined;
    throw new AgentApiError(
      String(data.error || `Agent request failed (HTTP ${res.status}).`),
      diagnostic || {
        requestId: String(data.requestId || ''),
        taskId: String(data.taskId || '') || null,
        uid: auth.currentUser?.uid || 'unauthenticated',
        agentSlug: slug,
        operation: `AGENT_RUN:${action || 'default'}`,
        errorCode: String(data.code || `HTTP_${res.status}`),
        httpStatus: res.status,
        message: String(data.error || `HTTP ${res.status}`),
      }
    );
  }

  if (mutations.length > 0) {
    await commitClientMutations(mutations, {
      requestId: String(data.requestId || ''),
      taskId: String(data.taskId || ''),
      detectedRole: String(data.detectedRole || ''),
      agentSlug: slug,
      agentName: String(data.agentName || ''),
    });
  }

  return data as unknown as RunAgentResponse;
}

export async function decideAgentApprovalApi(params: {
  approvalId: string;
  decision: 'approve' | 'reject';
  decisionNote?: string;
  recipientIgScopedId?: string;
  workspaceContext?: WorkspaceContextInput;
}): Promise<{
  requestId?: string;
  approvalId: string;
  status: string;
  executionMessage: string;
}> {
  const headers = await getReplayProtectedHeaders();
  const res = await fetch(
    `/api/agents/approvals/${encodeURIComponent(params.approvalId)}/decide`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        decision: params.decision,
        decisionNote: params.decisionNote || '',
        recipientIgScopedId: params.recipientIgScopedId || '',
        workspaceContext: params.workspaceContext,
      }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const mutations = Array.isArray(data.clientMutations)
    ? (data.clientMutations as ClientMutation[])
    : [];

  if (!res.ok) {
    if (mutations.length > 0) {
      await commitClientMutations(mutations, {
        requestId: String(data.requestId || ''),
        detectedRole: 'ceo',
      }).catch(() => {});
    }
    throw new AgentApiError(
      String(data.error || `Approval decision failed (HTTP ${res.status}).`),
      (data.diagnostic as AgentErrorDiagnostic | undefined) || {
        requestId: String(data.requestId || ''),
        uid: auth.currentUser?.uid || 'unauthenticated',
        operation: `APPROVAL_${params.decision.toUpperCase()}`,
        collection: 'agentApprovals',
        docId: params.approvalId,
        errorCode: `HTTP_${res.status}`,
        httpStatus: res.status,
      }
    );
  }

  if (mutations.length > 0) {
    await commitClientMutations(mutations, {
      requestId: String(data.requestId || ''),
      detectedRole: 'ceo',
    });
  }

  return {
    requestId: typeof data.requestId === 'string' ? data.requestId : undefined,
    approvalId: String(data.approvalId || params.approvalId),
    status: String(data.status || ''),
    executionMessage: String(data.executionMessage || 'Decision saved.'),
  };
}

export async function fetchIntegrationsStatus(): Promise<ExternalIntegrationStatusItem[]> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/status', { headers });
  const data = (await res.json().catch(() => ({}))) as {
    integrations?: ExternalIntegrationStatusItem[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to load integration status (HTTP ${res.status}).`);
  }
  return data.integrations || [];
}

export async function testEmailIntegrationApi(to?: string): Promise<{
  status: string;
  dispatched: boolean;
  message: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/email/test', {
    method: 'POST',
    headers,
    body: JSON.stringify({ to }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return {
    status: String(data.status || (res.ok ? 'CONNECTED' : 'DISCONNECTED')),
    dispatched: Boolean(data.dispatched),
    message: String(data.message || data.error || 'Email check completed.'),
  };
}
