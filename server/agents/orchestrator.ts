import { BOOTSTRAPPED_CEO_EMAIL, DEFAULT_GEMINI_MODEL } from '../config.ts';
import type { VerifiedFirebaseUser } from '../firebaseAuth.ts';
import {
  FirestoreRestError,
  VALID_DOC_ID_REGEX,
  assertValidCollection,
  assertValidDocId,
  fsCreateDoc,
  fsGetDoc,
  fsListCollection,
  fsPatchDoc,
  isPermissionDeniedError,
  makeSafeDocId,
  sanitizeStr,
  type ClientMutation,
} from '../firestoreRest.ts';
import {
  checkFinalFileReleaseEligibility,
  dispatchApprovedEmail,
  dispatchApprovedInstagramDm,
} from '../integrations.ts';
import { buildSafeDiagnostic, logAgentError, logAgentEvent, makeRequestId } from '../logger.ts';
import {
  abortApprovalDecision,
  beginApprovalDecision,
  completeApprovalDecision,
} from '../replayGuard.ts';
import {
  clientManagementAgentDefinition,
  editorHiringAgentDefinition,
  salesAgentDefinition,
  type AgentDefinition,
  type AgentRunContext,
  type AgentSlug,
  type UserRole,
  type WorkspaceContextSnapshot,
} from './definitions.ts';
import {
  ceoAssistantAgentDefinition,
  notificationAgentDefinition,
  projectManagementAgentDefinition,
} from './operationsDefinitions.ts';

export const AGENT_REGISTRY: Record<AgentSlug, AgentDefinition> = {
  sales: salesAgentDefinition,
  client_management: clientManagementAgentDefinition,
  editor_hiring: editorHiringAgentDefinition,
  project_management: projectManagementAgentDefinition,
  notifications: notificationAgentDefinition,
  ceo_assistant: ceoAssistantAgentDefinition,
};

export function isAgentSlug(val: string): val is AgentSlug {
  return val in AGENT_REGISTRY;
}

/**
 * Server-side CEO-controlled agent pause/active state cache.
 * Non-CEO users can NEVER override this cache via workspaceContext.
 */
const agentControlCache = new Map<AgentSlug, 'active' | 'paused'>();

export function syncAgentControlCache(states: Partial<Record<AgentSlug, string>>): void {
  for (const [slug, status] of Object.entries(states)) {
    if (isAgentSlug(slug) && (status === 'active' || status === 'paused')) {
      agentControlCache.set(slug, status);
    }
  }
}

export function getCachedAgentControlStatus(slug: AgentSlug): 'active' | 'paused' {
  return agentControlCache.get(slug) || 'paused';
}

export function resetAgentControlCacheForTesting(): void {
  agentControlCache.clear();
}

export interface VerifiedActorProfile {
  role: UserRole;
  status: string;
  displayName: string;
  isBootstrappedCeo: boolean;
  source: 'bootstrapped_ceo_token' | 'firestore_users_doc' | 'default_least_privilege';
}

/**
 * Authoritatively resolves the authenticated user's role on the server.
 * - Bootstrapped founder email (bbhanu427@gmail.com) with verified Firebase ID token
 *   is ALWAYS recognized as active CEO, matching isBootstrappedCeo() in firestore.rules.
 * - Non-founder users are looked up in Firestore users/{uid}; on any lookup failure they
 *   fail closed to least-privilege 'client' (never escalating privileges).
 */
export async function resolveVerifiedUserRole(
  authUser: VerifiedFirebaseUser,
  requestId = makeRequestId()
): Promise<VerifiedActorProfile> {
  const isBootstrappedCeo =
    authUser.emailVerified === true &&
    authUser.email.trim().toLowerCase() === BOOTSTRAPPED_CEO_EMAIL.toLowerCase();

  let userDoc: (Record<string, unknown> & { id: string }) | null = null;
  try {
    userDoc = await fsGetDoc<Record<string, unknown>>('users', authUser.uid, authUser.idToken);
  } catch (err) {
    const restErr = err instanceof FirestoreRestError ? err : null;
    logAgentError({
      requestId,
      uid: authUser.uid,
      detectedRole: isBootstrappedCeo ? 'ceo' : 'client',
      operation: restErr?.operation || 'GET',
      collection: 'users',
      docId: authUser.uid,
      errorCode: restErr?.errorCode || 'USERS_LOOKUP_ERROR',
      httpStatus: restErr?.httpStatus,
      message:
        err instanceof Error
          ? `users/{uid} lookup fell back (${err.message})`
          : 'users/{uid} lookup failed',
    });
  }

  if (isBootstrappedCeo) {
    return {
      role: 'ceo',
      status: 'active',
      displayName: sanitizeStr(userDoc?.displayName || authUser.name || 'Founder', 120),
      isBootstrappedCeo: true,
      source: 'bootstrapped_ceo_token',
    };
  }

  if (userDoc) {
    const rawRole = String(userDoc.role || 'client');
    const safeRole: UserRole =
      rawRole === 'ceo' || rawRole === 'operations' || rawRole === 'editor' || rawRole === 'client'
        ? rawRole
        : 'client';
    const status = String(userDoc.status || 'active');
    const displayName = sanitizeStr(userDoc.displayName || authUser.name, 120);
    return {
      role: safeRole,
      status,
      displayName,
      isBootstrappedCeo: false,
      source: 'firestore_users_doc',
    };
  }

  return {
    role: 'client',
    status: 'active',
    displayName: sanitizeStr(authUser.name, 120) || 'Motionexa User',
    isBootstrappedCeo: false,
    source: 'default_least_privilege',
  };
}

type MutationPolicyScope =
  | { kind: 'agent_run'; slug: AgentSlug; role: UserRole; uid: string }
  | { kind: 'approval_decision'; role: UserRole; uid: string; approvalId: string };

/**
 * Server-Side Mutation Policy Firewall.
 * Guarantees backend recommendations in runAgentExecution can NEVER emit privileged mutations
 * (users, companySettings, clients, projects, or agentApprovals updates) and cannot bypass CEO approval.
 */
function assertMutationAllowedByServerPolicy(
  mutation: ClientMutation,
  scope: MutationPolicyScope
): void {
  assertValidCollection(mutation.collection);
  assertValidDocId(mutation.collection, mutation.docId, mutation.op === 'set' ? 'CREATE' : 'UPDATE');

  // NEVER allow agent/approval mutations to alter users or companySettings
  if (mutation.collection === 'users' || mutation.collection === 'companySettings') {
    throw new Error(`Security policy blocked mutation on restricted collection "${mutation.collection}".`);
  }

  if (scope.kind === 'agent_run') {
    const { slug, role, uid } = scope;
    const col = mutation.collection;

    if (col === 'agentTasks') {
      if (mutation.op !== 'set' || mutation.data.triggeredByUid !== uid || mutation.data.triggeredByRole !== role) {
        throw new Error('Security policy blocked unauthorized agentTasks mutation.');
      }
      return;
    }

    if (col === 'activityLogs') {
      if (mutation.op !== 'set' || mutation.data.actorUid !== uid || mutation.data.actorRole !== role) {
        throw new Error('Security policy blocked unauthorized activityLogs mutation.');
      }
      return;
    }

    if (col === 'agentApprovals') {
      const canCreateApproval =
        role === 'ceo' ||
        (role === 'operations' &&
          slug === 'project_management' &&
          mutation.data.targetCollection === 'projects' &&
          ['assign_editor', 'release_final_files'].includes(String(mutation.data.actionType)));
      if (
        mutation.op !== 'set' ||
        !canCreateApproval ||
        mutation.data.status !== 'pending' ||
        mutation.data.decidedByUid !== 'pending' ||
        mutation.data.requestedByUid !== uid
      ) {
        throw new Error('Security policy blocked non-pending or unauthorized agentApprovals mutation.');
      }
      return;
    }

    if (col === 'aiAgents') {
      if (role !== 'ceo' || mutation.op !== 'update' || mutation.docId !== slug || mutation.data.updatedBy !== uid) {
        throw new Error('Security policy blocked unauthorized aiAgents mutation.');
      }
      return;
    }

    if (col === 'leads') {
      if (role !== 'ceo' || slug !== 'sales') {
        throw new Error('Security policy blocked unauthorized leads mutation.');
      }
      return;
    }

    if (col === 'notifications') {
      if (
        mutation.op !== 'set' ||
        slug !== 'notifications' ||
        (role !== 'ceo' && role !== 'operations') ||
        mutation.data.createdBy !== uid
      ) {
        throw new Error('Security policy blocked unauthorized notifications mutation.');
      }
      return;
    }

    // Any other collection (clients, projects, inquiries) is strictly forbidden during agent_run!
    throw new Error(
      `Security policy blocked direct ${mutation.op} on "${col}" during agent run. CEO approval is required.`
    );
  }

  // scope.kind === 'approval_decision'
  if (scope.role !== 'ceo') {
    throw new Error('Security policy blocked non-CEO approval execution mutation.');
  }
  const allowedApprovalTargets = new Set(['agentApprovals', 'leads', 'projects', 'inquiries', 'clients']);
  if (!allowedApprovalTargets.has(mutation.collection)) {
    throw new Error(`Security policy blocked approval mutation on "${mutation.collection}".`);
  }
  if (mutation.collection === 'agentApprovals') {
    if (mutation.op !== 'update' || mutation.docId !== scope.approvalId || mutation.data.decidedByUid !== scope.uid) {
      throw new Error('Security policy blocked tampered agentApprovals update.');
    }
  }
}

function createServerFirstPersistenceBridge(params: {
  requestId: string;
  uid: string;
  role: UserRole;
  idToken: string;
  policyScope: MutationPolicyScope;
  agentSlug?: AgentSlug;
  agentName?: string;
}) {
  const clientMutations: ClientMutation[] = [];

  const getDocWithMeta = async <T extends Record<string, unknown>>(
    collection: string,
    docId: string,
    fallback?: (T & { id: string }) | null
  ): Promise<{ doc: (T & { id: string }) | null; authoritative: boolean }> => {
    assertValidCollection(collection);
    assertValidDocId(collection, docId, 'GET');
    try {
      const doc = await fsGetDoc<T>(collection, docId, params.idToken);
      return { doc, authoritative: true };
    } catch (err) {
      if (isPermissionDeniedError(err) && fallback !== undefined) {
        logAgentError({
          requestId: params.requestId,
          uid: params.uid,
          detectedRole: params.role,
          agentSlug: params.agentSlug,
          agentName: params.agentName,
          operation: err.operation,
          collection: err.collection,
          docId: err.docId,
          errorCode: err.errorCode,
          httpStatus: err.httpStatus,
          message: `Server REST read denied on ${collection}/${docId}; using fallback workspace snapshot.`,
        });
        return { doc: fallback, authoritative: false };
      }
      throw err;
    }
  };

  const getDoc = async <T extends Record<string, unknown>>(
    collection: string,
    docId: string,
    fallback?: (T & { id: string }) | null
  ): Promise<(T & { id: string }) | null> => {
    const res = await getDocWithMeta<T>(collection, docId, fallback);
    return res.doc;
  };

  const listCollection = async <T extends Record<string, unknown>>(
    collection: string,
    pageSize = 100,
    fallback?: Array<T & { id: string }>
  ): Promise<Array<T & { id: string }>> => {
    assertValidCollection(collection);
    try {
      return await fsListCollection<T>(collection, params.idToken, pageSize);
    } catch (err) {
      if (isPermissionDeniedError(err) && fallback !== undefined) {
        logAgentError({
          requestId: params.requestId,
          uid: params.uid,
          detectedRole: params.role,
          agentSlug: params.agentSlug,
          agentName: params.agentName,
          operation: err.operation,
          collection: err.collection,
          errorCode: err.errorCode,
          httpStatus: err.httpStatus,
          message: `Server REST list denied on ${collection}; using verified workspace snapshot (${fallback.length} records).`,
        });
        return fallback;
      }
      throw err;
    }
  };

  const createDoc = async (
    collection: string,
    docId: string,
    fieldsObj: Record<string, unknown>,
    serverTimeFields: string[]
  ): Promise<'server' | 'client_sdk_commit'> => {
    const mutation: ClientMutation = {
      op: 'set',
      collection,
      docId,
      data: fieldsObj,
      serverTimeFields,
    };
    assertMutationAllowedByServerPolicy(mutation, params.policyScope);

    try {
      await fsCreateDoc(collection, docId, fieldsObj, serverTimeFields, params.idToken);
      return 'server';
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        logAgentError({
          requestId: params.requestId,
          uid: params.uid,
          detectedRole: params.role,
          agentSlug: params.agentSlug,
          agentName: params.agentName,
          operation: err.operation,
          collection: err.collection,
          docId: err.docId,
          errorCode: err.errorCode,
          httpStatus: err.httpStatus,
          message: `Server REST CREATE denied on ${collection}/${docId}; queuing verified Client SDK commit under firestore.rules.`,
        });
        clientMutations.push(mutation);
        return 'client_sdk_commit';
      }
      throw err;
    }
  };

  const patchDoc = async (
    collection: string,
    docId: string,
    fieldsObj: Record<string, unknown>,
    serverTimeFields: string[]
  ): Promise<'server' | 'client_sdk_commit'> => {
    const mutation: ClientMutation = {
      op: 'update',
      collection,
      docId,
      data: fieldsObj,
      serverTimeFields,
    };
    assertMutationAllowedByServerPolicy(mutation, params.policyScope);

    try {
      await fsPatchDoc(collection, docId, fieldsObj, serverTimeFields, params.idToken);
      return 'server';
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        logAgentError({
          requestId: params.requestId,
          uid: params.uid,
          detectedRole: params.role,
          agentSlug: params.agentSlug,
          agentName: params.agentName,
          operation: err.operation,
          collection: err.collection,
          docId: err.docId,
          errorCode: err.errorCode,
          httpStatus: err.httpStatus,
          message: `Server REST UPDATE denied on ${collection}/${docId}; queuing verified Client SDK commit under firestore.rules.`,
        });
        clientMutations.push(mutation);
        return 'client_sdk_commit';
      }
      throw err;
    }
  };

  return {
    getDoc,
    getDocWithMeta,
    listCollection,
    createDoc,
    patchDoc,
    clientMutations,
  };
}

export async function runAgentExecution(params: {
  requestId?: string;
  authUser: VerifiedFirebaseUser;
  slug: AgentSlug;
  action?: string;
  payload: Record<string, unknown>;
  workspaceContext?: WorkspaceContextSnapshot;
}): Promise<{
  httpStatus: number;
  body: Record<string, unknown>;
}> {
  const requestId = params.requestId || makeRequestId();
  const agentDef = AGENT_REGISTRY[params.slug];
  const actor = await resolveVerifiedUserRole(params.authUser, requestId);
  const action = sanitizeStr(params.action || agentDef.defaultAction, 80) || agentDef.defaultAction;

  logAgentEvent({
    requestId,
    uid: params.authUser.uid,
    detectedRole: actor.role,
    agentSlug: params.slug,
    agentName: agentDef.name,
    operation: `AGENT_RUN_START:${action}`,
    message: `Authenticated ${actor.role} (${actor.source}) invoked ${agentDef.name} action="${action}".`,
  });

  if (actor.status !== 'active') {
    const diagnostic = buildSafeDiagnostic({
      requestId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      agentSlug: params.slug,
      agentName: agentDef.name,
      operation: `AGENT_RUN:${action}`,
      collection: 'users',
      docId: params.authUser.uid,
      errorCode: 'ACCOUNT_INACTIVE',
      httpStatus: 403,
      message: 'Your Motionexa OS account is not active.',
    });
    logAgentError({
      requestId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      agentSlug: params.slug,
      agentName: agentDef.name,
      operation: `AGENT_RUN:${action}`,
      collection: 'users',
      docId: params.authUser.uid,
      errorCode: 'ACCOUNT_INACTIVE',
      httpStatus: 403,
      message: 'Blocked inactive account.',
    });
    return {
      httpStatus: 403,
      body: { error: 'Your Motionexa OS account is not active.', requestId, diagnostic },
    };
  }

  if (!agentDef.allowedRoles.includes(actor.role)) {
    const errorMsg = `Role "${actor.role}" is not authorized to invoke ${agentDef.name}. Allowed roles: ${agentDef.allowedRoles.join(', ')}.`;
    const diagnostic = buildSafeDiagnostic({
      requestId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      agentSlug: params.slug,
      agentName: agentDef.name,
      operation: `AGENT_RUN:${action}`,
      collection: 'aiAgents',
      docId: params.slug,
      errorCode: 'ROLE_FORBIDDEN',
      httpStatus: 403,
      message: errorMsg,
    });
    logAgentError({
      requestId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      agentSlug: params.slug,
      agentName: agentDef.name,
      operation: `AGENT_RUN:${action}`,
      collection: 'aiAgents',
      docId: params.slug,
      errorCode: 'ROLE_FORBIDDEN',
      httpStatus: 403,
      message: errorMsg,
    });
    return {
      httpStatus: 403,
      body: { error: errorMsg, requestId, diagnostic },
    };
  }

  const bridge = createServerFirstPersistenceBridge({
    requestId,
    uid: params.authUser.uid,
    role: actor.role,
    idToken: params.authUser.idToken,
    policyScope: {
      kind: 'agent_run',
      slug: params.slug,
      role: actor.role,
      uid: params.authUser.uid,
    },
    agentSlug: params.slug,
    agentName: agentDef.name,
  });

  // Enforce server-side pause/resume check:
  // 1) Try authoritative Firestore aiAgents/{slug}.
  // 2) If server REST is denied on Starter Tier:
  //    - Non-CEO callers NEVER override pause state via workspaceContext.agentControl;
  //      they strictly read the server's CEO-controlled agentControlCache (default: 'paused').
  //    - CEO falls back to workspaceContext.agentControl or agentControlCache.
  const fallbackControl: (Record<string, unknown> & { id: string }) | null =
    actor.role === 'ceo' && params.workspaceContext?.agentControl
      ? {
          id: params.slug,
          status: params.workspaceContext.agentControl.status || getCachedAgentControlStatus(params.slug),
          tasksCompleted: Number(params.workspaceContext.agentControl.tasksCompleted || 0),
        }
      : {
          id: params.slug,
          status: getCachedAgentControlStatus(params.slug),
          tasksCompleted: 0,
        };

  const controlResult = await bridge.getDocWithMeta<Record<string, unknown>>(
    'aiAgents',
    params.slug,
    fallbackControl
  );
  const agentControlDoc = controlResult.doc;
  const currentAgentStatus = String(agentControlDoc?.status || 'paused');

  if (controlResult.authoritative && (currentAgentStatus === 'active' || currentAgentStatus === 'paused')) {
    agentControlCache.set(params.slug, currentAgentStatus);
  } else if (actor.role === 'ceo' && (currentAgentStatus === 'active' || currentAgentStatus === 'paused')) {
    agentControlCache.set(params.slug, currentAgentStatus);
  }

  if (currentAgentStatus !== 'active') {
    const blockedMsg = `${agentDef.name} is currently ${currentAgentStatus.toUpperCase()}. Activate it in AI Agent Management before running tasks.`;
    const taskId = makeSafeDocId('tsk');
    await bridge
      .createDoc(
        'agentTasks',
        taskId,
        {
          agentSlug: params.slug,
          actionType: action,
          status: 'blocked_paused',
          inputSummary: `Attempted action "${action}" while paused`,
          outputSummary: blockedMsg,
          modelUsed: DEFAULT_GEMINI_MODEL,
          promptTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          durationMs: 1,
          attempts: 0,
          errorMessage: blockedMsg,
          triggeredByUid: params.authUser.uid,
          triggeredByRole: actor.role,
        },
        ['createdAt', 'updatedAt']
      )
      .catch((logErr) => {
        logAgentError({
          requestId,
          taskId,
          uid: params.authUser.uid,
          detectedRole: actor.role,
          agentSlug: params.slug,
          agentName: agentDef.name,
          operation: 'CREATE',
          collection: 'agentTasks',
          docId: taskId,
          errorCode: 'TASK_LOG_WRITE_FAILED',
          message: logErr instanceof Error ? logErr.message : 'Unable to log paused task.',
        });
      });

    const diagnostic = buildSafeDiagnostic({
      requestId,
      taskId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      agentSlug: params.slug,
      agentName: agentDef.name,
      operation: `AGENT_RUN:${action}`,
      collection: 'aiAgents',
      docId: params.slug,
      errorCode: 'AGENT_PAUSED',
      httpStatus: 409,
      message: blockedMsg,
    });

    return {
      httpStatus: 409,
      body: {
        error: blockedMsg,
        code: 'AGENT_PAUSED',
        requestId,
        taskId,
        diagnostic,
        persistenceMode: bridge.clientMutations.length > 0 ? 'client_sdk_commit' : 'server',
        clientMutations: bridge.clientMutations,
      },
    };
  }

  const runCtx: AgentRunContext = {
    requestId,
    uid: params.authUser.uid,
    email: params.authUser.email,
    displayName: actor.displayName,
    role: actor.role,
    idToken: params.authUser.idToken,
    action,
    payload: params.payload || {},
    workspaceContext: params.workspaceContext,
    getDoc: bridge.getDoc,
    listCollection: bridge.listCollection,
    createDoc: bridge.createDoc,
    patchDoc: bridge.patchDoc,
  };

  try {
    const outcome = await agentDef.execute(runCtx);
    const taskId = makeSafeDocId('tsk');

    await bridge.createDoc(
      'agentTasks',
      taskId,
      {
        agentSlug: params.slug,
        actionType: action,
        status: outcome.status,
        inputSummary: sanitizeStr(outcome.inputSummary, 1000),
        outputSummary: sanitizeStr(outcome.outputSummary, 3000),
        modelUsed: sanitizeStr(outcome.modelUsed, 80) || DEFAULT_GEMINI_MODEL,
        promptTokens: Math.max(0, Math.round(outcome.promptTokens)),
        outputTokens: Math.max(0, Math.round(outcome.outputTokens)),
        totalTokens: Math.max(0, Math.round(outcome.totalTokens)),
        durationMs: Math.max(0, Math.round(outcome.durationMs)),
        attempts: Math.max(0, Math.min(10, Math.round(outcome.attempts))),
        errorMessage: '',
        triggeredByUid: params.authUser.uid,
        triggeredByRole: actor.role,
      },
      ['createdAt', 'updatedAt']
    );

    // Update aiAgents/{slug} stats and mark integrationState='connected' ONLY after a real task succeeded
    if (actor.role === 'ceo') {
      const prevCount = Number(
        agentControlDoc?.tasksCompleted ?? params.workspaceContext?.agentControl?.tasksCompleted ?? 0
      );
      const nextCount = Math.max(1, prevCount + 1);
      await bridge.patchDoc(
        'aiAgents',
        params.slug,
        {
          integrationState: 'connected',
          tasksCompleted: nextCount,
          lastActionSummary: sanitizeStr(outcome.outputSummary, 300),
          updatedBy: params.authUser.uid,
        },
        ['updatedAt']
      );
    }

    // Record immutable activity log
    await bridge.createDoc(
      'activityLogs',
      makeSafeDocId('log'),
      {
        actorUid: params.authUser.uid,
        actorName: actor.displayName,
        actorRole: actor.role,
        category: 'agent',
        action: sanitizeStr(`Ran ${agentDef.name} (${action})`, 200),
        details: sanitizeStr(
          `${outcome.status} · ${outcome.totalTokens} tokens · ${outcome.createdApprovalIds.length} approval(s) queued`,
          500
        ),
      },
      ['createdAt']
    );

    const persistenceMode = bridge.clientMutations.length > 0 ? 'client_sdk_commit' : 'server';

    logAgentEvent({
      requestId,
      taskId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      agentSlug: params.slug,
      agentName: agentDef.name,
      operation: `AGENT_RUN_SUCCESS:${action}`,
      httpStatus: 200,
      message: `Completed (${outcome.status}) in ${outcome.durationMs}ms · ${outcome.totalTokens} tokens · persistence=${persistenceMode} (${bridge.clientMutations.length} client mutations).`,
    });

    return {
      httpStatus: 200,
      body: {
        requestId,
        taskId,
        agentSlug: params.slug,
        agentName: agentDef.name,
        action,
        detectedRole: actor.role,
        persistenceMode,
        clientMutations: bridge.clientMutations,
        ...outcome,
      },
    };
  } catch (err) {
    const restErr = err instanceof FirestoreRestError ? err : null;
    const message = err instanceof Error ? err.message : 'Agent execution failed.';
    const extra = err as { attempts?: number; durationMs?: number };
    const taskId = makeSafeDocId('tsk');
    const isValidationErr =
      restErr?.httpStatus === 400 ||
      message.startsWith('Invalid leadId') ||
      message.startsWith('Invalid inquiryId') ||
      message.startsWith('Invalid projectId');
    const errorCode = restErr?.errorCode || (isValidationErr ? 'INVALID_INPUT' : 'AGENT_EXECUTION_ERROR');
    const httpStatus = restErr?.httpStatus === 403 ? 403 : isValidationErr ? 400 : 500;

    logAgentError({
      requestId,
      taskId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      agentSlug: params.slug,
      agentName: agentDef.name,
      operation: restErr?.operation || `AGENT_RUN:${action}`,
      collection: restErr?.collection,
      docId: restErr?.docId,
      errorCode,
      httpStatus,
      message,
    });

    await bridge
      .createDoc(
        'agentTasks',
        taskId,
        {
          agentSlug: params.slug,
          actionType: action,
          status: 'failed',
          inputSummary: `Action: ${action}`,
          outputSummary: '',
          modelUsed: DEFAULT_GEMINI_MODEL,
          promptTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          durationMs: Number(extra.durationMs || 1),
          attempts: Number(extra.attempts || 1),
          errorMessage: sanitizeStr(message, 500),
          triggeredByUid: params.authUser.uid,
          triggeredByRole: actor.role,
        },
        ['createdAt', 'updatedAt']
      )
      .catch(() => {});

    const diagnostic = buildSafeDiagnostic({
      requestId,
      taskId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      agentSlug: params.slug,
      agentName: agentDef.name,
      operation: restErr?.operation || `AGENT_RUN:${action}`,
      collection: restErr?.collection,
      docId: restErr?.docId,
      errorCode,
      httpStatus,
      message,
    });

    return {
      httpStatus,
      body: {
        error: message,
        code: errorCode,
        requestId,
        taskId,
        diagnostic,
        persistenceMode: bridge.clientMutations.length > 0 ? 'client_sdk_commit' : 'server',
        clientMutations: bridge.clientMutations,
      },
    };
  }
}

export async function decideAgentApproval(params: {
  requestId?: string;
  authUser: VerifiedFirebaseUser;
  approvalId: string;
  decision: 'approve' | 'reject';
  decisionNote?: string;
  recipientIgScopedId?: string;
  workspaceContext?: WorkspaceContextSnapshot;
}): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  const requestId = params.requestId || makeRequestId();
  if (!VALID_DOC_ID_REGEX.test(params.approvalId)) {
    return {
      httpStatus: 400,
      body: { error: 'Invalid approvalId.', code: 'INVALID_DOCUMENT_ID', requestId },
    };
  }

  const actor = await resolveVerifiedUserRole(params.authUser, requestId);

  if (actor.role !== 'ceo' || actor.status !== 'active') {
    const msg = 'Only an active CEO can approve or reject sensitive AI agent actions.';
    logAgentError({
      requestId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      operation: `APPROVAL_${params.decision.toUpperCase()}`,
      collection: 'agentApprovals',
      docId: params.approvalId,
      errorCode: 'CEO_REQUIRED',
      httpStatus: 403,
      message: msg,
    });
    return {
      httpStatus: 403,
      body: {
        error: msg,
        code: 'CEO_REQUIRED',
        requestId,
        diagnostic: buildSafeDiagnostic({
          requestId,
          uid: params.authUser.uid,
          detectedRole: actor.role,
          operation: `APPROVAL_${params.decision.toUpperCase()}`,
          collection: 'agentApprovals',
          docId: params.approvalId,
          errorCode: 'CEO_REQUIRED',
          httpStatus: 403,
          message: msg,
        }),
      },
    };
  }

  // Server-side replay & concurrency lock
  const lock = beginApprovalDecision(params.approvalId);
  if (!lock.allowed) {
    logAgentError({
      requestId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      operation: `APPROVAL_${params.decision.toUpperCase()}`,
      collection: 'agentApprovals',
      docId: params.approvalId,
      errorCode: lock.errorCode,
      httpStatus: 409,
      message: lock.reason,
    });
    return {
      httpStatus: 409,
      body: {
        error: lock.reason,
        code: lock.errorCode,
        requestId,
        diagnostic: buildSafeDiagnostic({
          requestId,
          uid: params.authUser.uid,
          detectedRole: actor.role,
          operation: `APPROVAL_${params.decision.toUpperCase()}`,
          collection: 'agentApprovals',
          docId: params.approvalId,
          errorCode: lock.errorCode,
          httpStatus: 409,
          message: lock.reason,
        }),
      },
    };
  }

  const bridge = createServerFirstPersistenceBridge({
    requestId,
    uid: params.authUser.uid,
    role: actor.role,
    idToken: params.authUser.idToken,
    policyScope: {
      kind: 'approval_decision',
      role: actor.role,
      uid: params.authUser.uid,
      approvalId: params.approvalId,
    },
  });

  try {
    const fallbackApproval =
      params.workspaceContext?.approvals?.find((a) => a.id === params.approvalId) || null;
    const approvalResult = await bridge.getDocWithMeta<Record<string, unknown>>(
      'agentApprovals',
      params.approvalId,
      fallbackApproval
    );
    const approval = approvalResult.doc;
    if (!approval) {
      abortApprovalDecision(params.approvalId);
      return {
        httpStatus: 404,
        body: { error: 'Approval record not found.', requestId },
      };
    }

    const currentStatus = String(approval.status || '');
    if (currentStatus === 'rejected' || currentStatus === 'executed') {
      completeApprovalDecision(params.approvalId, currentStatus, params.authUser.uid);
      return {
        httpStatus: 409,
        body: {
          error: `Approval is already finalized with status "${currentStatus}".`,
          code: 'APPROVAL_FINALIZED',
          requestId,
        },
      };
    }

    const note = sanitizeStr(params.decisionNote || '', 500);

    if (params.decision === 'reject') {
      await bridge.patchDoc(
        'agentApprovals',
        params.approvalId,
        {
          status: 'rejected',
          decisionNote: note || 'Rejected by CEO',
          decidedByUid: params.authUser.uid,
        },
        ['updatedAt']
      );

      completeApprovalDecision(params.approvalId, 'rejected', params.authUser.uid);
      return {
        httpStatus: 200,
        body: {
          requestId,
          approvalId: params.approvalId,
          status: 'rejected',
          executionMessage: 'Action rejected by CEO. No external or database mutation occurred.',
          persistenceMode: bridge.clientMutations.length > 0 ? 'client_sdk_commit' : 'server',
          clientMutations: bridge.clientMutations,
        },
      };
    }

    // CEO approved: first transition pending -> approved (honors strict forward state machine in firestore.rules)
    if (currentStatus === 'pending') {
      await bridge.patchDoc(
        'agentApprovals',
        params.approvalId,
        {
          status: 'approved',
          decisionNote: note || 'Approved by CEO',
          decidedByUid: params.authUser.uid,
        },
        ['updatedAt']
      );
    }

    const actionType = String(approval.actionType || '');
    const targetId = String(approval.targetId || '');
    if (!VALID_DOC_ID_REGEX.test(targetId)) {
      abortApprovalDecision(params.approvalId);
      return {
        httpStatus: 400,
        body: {
          error: 'Approval record references an invalid targetId.',
          code: 'INVALID_DOCUMENT_ID',
          requestId,
        },
      };
    }

    let finalStatus: 'approved' | 'executed' = 'approved';
    let executionMessage = 'Approved by CEO.';

    if (actionType === 'send_email_outreach') {
      const fallbackLead = params.workspaceContext?.leads?.find((l) => l.id === targetId) || null;
      const leadRes = await bridge.getDocWithMeta<Record<string, unknown>>('leads', targetId, fallbackLead);
      if (!leadRes.doc) {
        executionMessage = 'Approved, but linked lead document no longer exists.';
      } else {
        await bridge.patchDoc('leads', targetId, { outreachStatus: 'APPROVED' }, ['updatedAt']);
        // SECURITY: Never dispatch external email from unverified client-supplied workspaceContext!
        if (!approvalResult.authoritative || !leadRes.authoritative) {
          executionMessage =
            'Approved and marked APPROVED in CRM. External email dispatch blocked because server-side Firestore verification was unavailable (prevents spoofed recipient or opt-out bypass).';
        } else {
          const dispatch = await dispatchApprovedEmail({
            to: String(leadRes.doc.businessEmail || ''),
            subject: String(leadRes.doc.draftEmailSubject || 'Motionexa Agency'),
            textBody: String(leadRes.doc.draftEmailBody || ''),
            unsubscribed: leadRes.doc.unsubscribed === true,
          });
          executionMessage = dispatch.message;
          if (dispatch.dispatched) {
            await bridge.patchDoc(
              'leads',
              targetId,
              {
                outreachStatus: 'CONTACTED',
                lastContactDate: new Date().toISOString().slice(0, 10),
              },
              ['updatedAt']
            );
            finalStatus = 'executed';
          }
        }
      }
    } else if (actionType === 'send_instagram_dm') {
      const fallbackLead = params.workspaceContext?.leads?.find((l) => l.id === targetId) || null;
      const leadRes = await bridge.getDocWithMeta<Record<string, unknown>>('leads', targetId, fallbackLead);
      if (!leadRes.doc) {
        executionMessage = 'Approved, but linked lead document no longer exists.';
      } else {
        await bridge.patchDoc('leads', targetId, { outreachStatus: 'APPROVED' }, ['updatedAt']);
        // SECURITY: Never dispatch external Instagram DM from unverified client-supplied workspaceContext!
        if (!approvalResult.authoritative || !leadRes.authoritative) {
          executionMessage =
            'Approved and marked APPROVED in CRM. External Instagram DM dispatch blocked because server-side Firestore verification was unavailable.';
        } else {
          const dispatch = await dispatchApprovedInstagramDm({
            recipientIgScopedId: sanitizeStr(params.recipientIgScopedId || '', 40),
            messageText: String(leadRes.doc.draftInstagramDm || ''),
          });
          executionMessage = dispatch.message;
          if (dispatch.dispatched) {
            await bridge.patchDoc(
              'leads',
              targetId,
              {
                outreachStatus: 'CONTACTED',
                lastContactDate: new Date().toISOString().slice(0, 10),
              },
              ['updatedAt']
            );
            finalStatus = 'executed';
          }
        }
      }
    } else if (actionType === 'assign_editor') {
      const parsed = JSON.parse(String(approval.payloadPreview || '{}')) as {
        recommendedEditorUid?: string;
      };
      const fallbackProj = params.workspaceContext?.projects?.find((p) => p.id === targetId) || null;
      const project = await bridge.getDoc<Record<string, unknown>>('projects', targetId, fallbackProj);
      const recUid = String(parsed.recommendedEditorUid || '');
      if (project && recUid && recUid !== 'unassigned' && VALID_DOC_ID_REGEX.test(recUid)) {
        const nextStatus =
          project.status === 'READY FOR ASSIGNMENT' || project.status === 'NEW'
            ? 'ASSIGNED'
            : String(project.status);
        await bridge.patchDoc(
          'projects',
          targetId,
          {
            editorUid: recUid,
            status: nextStatus,
          },
          ['updatedAt']
        );
        finalStatus = 'executed';
        executionMessage = `Assigned editor ${recUid} to project ${project.projectCode}.`;
      }
    } else if (actionType === 'release_final_files') {
      const fallbackProj = params.workspaceContext?.projects?.find((p) => p.id === targetId) || null;
      const project = await bridge.getDoc<Record<string, unknown>>('projects', targetId, fallbackProj);
      if (!project) {
        executionMessage = 'Project not found.';
      } else {
        const gate = checkFinalFileReleaseEligibility({
          paymentStatus: String(project.paymentStatus || ''),
          status: String(project.status || ''),
        });
        if (!gate.allowed) {
          abortApprovalDecision(params.approvalId);
          return {
            httpStatus: 409,
            body: {
              requestId,
              approvalId: params.approvalId,
              status: 'approved',
              code: 'PAYMENT_OR_APPROVAL_GATE_BLOCKED',
              error: gate.reason,
              persistenceMode: bridge.clientMutations.length > 0 ? 'client_sdk_commit' : 'server',
              clientMutations: bridge.clientMutations,
            },
          };
        }
        // Note: firestore.rules ALSO independently rejects status='COMPLETED' unless paymentStatus == 'paid'
        await bridge.patchDoc('projects', targetId, { status: 'COMPLETED' }, ['updatedAt']);
        finalStatus = 'executed';
        executionMessage = `Verified paid & client-approved. Marked project ${project.projectCode} COMPLETED for final master release.`;
      }
    } else if (actionType === 'approve_editor_hire') {
      const fallbackInq = params.workspaceContext?.inquiries?.find((i) => i.id === targetId) || null;
      const inq = await bridge.getDoc<Record<string, unknown>>('inquiries', targetId, fallbackInq);
      if (inq) {
        await bridge.patchDoc('inquiries', targetId, { status: 'reviewed' }, ['updatedAt']);
      }
      finalStatus = 'executed';
      executionMessage =
        'Hiring decision approved and recorded. Promote the editor user account inside Team & Roles once they sign in with Google.';
    } else if (actionType === 'create_client_quote') {
      const parsed = JSON.parse(String(approval.payloadPreview || '{}')) as Record<string, unknown>;
      const validServices = [
        'Video Editing',
        'Short-Form Content',
        'Long-Form Video',
        'Graphic Design',
        'Content Repurposing',
        'Full Retainer',
      ];
      const serviceRequested = validServices.includes(String(parsed.serviceRequested))
        ? String(parsed.serviceRequested)
        : 'Short-Form Content';
      const rawEmail = sanitizeStr(parsed.email || '', 200);
      const safeEmail = rawEmail.length >= 5 ? rawEmail : 'pending@client.com';
      const newClientId = makeSafeDocId('cli');
      await bridge.createDoc(
        'clients',
        newClientId,
        {
          ownerUid: 'unassigned',
          clientName: sanitizeStr(parsed.clientName || 'New Client', 120) || 'New Client',
          email: safeEmail,
          company: sanitizeStr(parsed.company || parsed.clientName || 'Client Brand', 140) || 'Client Brand',
          serviceRequested,
          numberOfVideos: Math.max(0, Math.min(1000, Number(parsed.numberOfVideos || 4))),
          videoDuration: sanitizeStr(parsed.videoDuration || '30-60s', 80),
          editingRequirements: sanitizeStr(parsed.editingRequirements || 'Approved AI quotation brief', 2000),
          referenceLinks: sanitizeStr(parsed.referenceLinks || '', 1000),
          deadline: sanitizeStr(parsed.deadline || '', 40),
          agreedPrice: Math.max(0, Math.min(10000000, Number(parsed.agreedPrice || 0))),
          revisionLimit: Math.max(0, Math.min(50, Number(parsed.revisionLimit || 2))),
          status: 'onboarding',
          createdBy: params.authUser.uid,
        },
        ['createdAt', 'updatedAt']
      );
      finalStatus = 'executed';
      executionMessage = `Approved quotation and created onboarding client record (${newClientId}).`;
    }

    if (finalStatus === 'executed') {
      await bridge.patchDoc(
        'agentApprovals',
        params.approvalId,
        {
          status: 'executed',
          decisionNote: sanitizeStr(`${note ? note + ' · ' : ''}${executionMessage}`, 500),
          decidedByUid: params.authUser.uid,
        },
        ['updatedAt']
      );
    }

    completeApprovalDecision(params.approvalId, finalStatus, params.authUser.uid);
    const persistenceMode = bridge.clientMutations.length > 0 ? 'client_sdk_commit' : 'server';

    return {
      httpStatus: 200,
      body: {
        requestId,
        approvalId: params.approvalId,
        status: finalStatus,
        executionMessage,
        persistenceMode,
        clientMutations: bridge.clientMutations,
      },
    };
  } catch (err) {
    abortApprovalDecision(params.approvalId);
    const restErr = err instanceof FirestoreRestError ? err : null;
    const message = err instanceof Error ? err.message : 'Execution failed after approval.';
    logAgentError({
      requestId,
      uid: params.authUser.uid,
      detectedRole: actor.role,
      operation: restErr?.operation || 'APPROVAL_EXEC',
      collection: restErr?.collection || 'agentApprovals',
      docId: restErr?.docId || params.approvalId,
      errorCode: restErr?.errorCode || 'APPROVAL_EXECUTION_ERROR',
      httpStatus: restErr?.httpStatus || 500,
      message,
    });
    return {
      httpStatus: restErr?.httpStatus === 403 ? 403 : 500,
      body: {
        requestId,
        approvalId: params.approvalId,
        status: 'approved',
        error: message,
        diagnostic: buildSafeDiagnostic({
          requestId,
          uid: params.authUser.uid,
          detectedRole: actor.role,
          operation: restErr?.operation || 'APPROVAL_EXEC',
          collection: restErr?.collection || 'agentApprovals',
          docId: restErr?.docId || params.approvalId,
          errorCode: restErr?.errorCode || 'APPROVAL_EXECUTION_ERROR',
          httpStatus: restErr?.httpStatus || 500,
          message,
        }),
      },
    };
  }
}
