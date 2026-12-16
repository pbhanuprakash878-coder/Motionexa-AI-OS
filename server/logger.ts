import crypto from 'node:crypto';

export interface AgentDiagnosticPayload {
  requestId: string;
  taskId?: string;
  uid: string;
  detectedRole: string;
  agentSlug?: string;
  agentName?: string;
  operation: string;
  collection?: string;
  docId?: string;
  errorCode?: string;
  httpStatus?: number;
  message: string;
}

export function makeRequestId(): string {
  return `req_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Redacts accidental secrets (Bearer tokens, Google API keys, JWTs) from diagnostic text.
 */
export function redactSecrets(input: string): string {
  return String(input || '')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[REDACTED_JWT]')
    .slice(0, 600);
}

export function buildSafeDiagnostic(payload: AgentDiagnosticPayload): Record<string, unknown> {
  return {
    timestamp: new Date().toISOString(),
    requestId: payload.requestId,
    taskId: payload.taskId || null,
    uid: payload.uid || 'unauthenticated',
    detectedRole: payload.detectedRole || 'unknown',
    agentSlug: payload.agentSlug || null,
    agentName: payload.agentName || null,
    operation: payload.operation,
    collection: payload.collection || null,
    docId: payload.docId || null,
    errorCode: payload.errorCode || null,
    httpStatus: payload.httpStatus ?? null,
    message: redactSecrets(payload.message),
  };
}

export function logAgentEvent(payload: AgentDiagnosticPayload): void {
  const safe = buildSafeDiagnostic(payload);
  if (!payload.errorCode) {
    delete safe.errorCode;
  }
  console.log('[MOTIONEXA_AGENT_EVENT]', JSON.stringify(safe));
}

export function logAgentError(payload: AgentDiagnosticPayload): void {
  const safe = buildSafeDiagnostic(payload);
  console.error('[MOTIONEXA_AGENT_ERROR]', JSON.stringify(safe));
}
