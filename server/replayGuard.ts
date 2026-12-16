import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from './firebaseAuth.ts';
import { buildSafeDiagnostic, logAgentError, makeRequestId } from './logger.ts';

const NONCE_REGEX = /^[a-zA-Z0-9_-]{16,128}$/;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000; // 5 minutes
const NONCE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_STORED_NONCES = 10000;

const usedNonces = new Map<string, number>();

interface ProcessedApprovalEntry {
  status: 'rejected' | 'executed';
  decidedByUid: string;
  decidedAt: number;
}

const inFlightApprovals = new Set<string>();
const processedApprovals = new Map<string, ProcessedApprovalEntry>();

function pruneExpiredNonces(now: number): void {
  if (usedNonces.size < 500) return;
  for (const [key, expiresAt] of usedNonces.entries()) {
    if (expiresAt <= now) {
      usedNonces.delete(key);
    }
  }
  if (usedNonces.size > MAX_STORED_NONCES) {
    const excess = usedNonces.size - MAX_STORED_NONCES;
    let removed = 0;
    for (const key of usedNonces.keys()) {
      usedNonces.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function verifyAndConsumeRequestNonce(params: {
  uid: string;
  nonce: string | undefined;
  timestampRaw: string | undefined;
}): { ok: true } | { ok: false; httpStatus: number; errorCode: string; error: string } {
  const nonce = String(params.nonce || '').trim();
  const timestampMs = Number(params.timestampRaw);
  const now = Date.now();

  if (!nonce || !Number.isFinite(timestampMs)) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: 'MISSING_REPLAY_HEADERS',
      error: 'Missing required X-Request-Nonce or X-Request-Timestamp security headers.',
    };
  }

  if (!NONCE_REGEX.test(nonce)) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: 'INVALID_REQUEST_NONCE',
      error: 'Invalid X-Request-Nonce format.',
    };
  }

  if (Math.abs(now - timestampMs) > MAX_CLOCK_SKEW_MS) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: 'STALE_REQUEST',
      error: 'Request timestamp is outside the allowed 5-minute replay window.',
    };
  }

  pruneExpiredNonces(now);

  const compositeKey = `${params.uid}:${nonce}`;
  const existingExpiry = usedNonces.get(compositeKey);
  if (existingExpiry && existingExpiry > now) {
    return {
      ok: false,
      httpStatus: 409,
      errorCode: 'REPLAY_DETECTED',
      error: 'Duplicate or replayed request nonce rejected.',
    };
  }

  usedNonces.set(compositeKey, now + NONCE_TTL_MS);
  return { ok: true };
}

export function requireReplayProtection(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const uid = req.authUser?.uid || 'unauthenticated';
  const check = verifyAndConsumeRequestNonce({
    uid,
    nonce: req.header('x-request-nonce'),
    timestampRaw: req.header('x-request-timestamp'),
  });

  if (!check.ok) {
    const requestId = makeRequestId();
    const diagnostic = buildSafeDiagnostic({
      requestId,
      uid,
      detectedRole: 'verified_token',
      operation: `REPLAY_GUARD:${req.method}:${req.path}`,
      errorCode: check.errorCode,
      httpStatus: check.httpStatus,
      message: check.error,
    });
    logAgentError({
      requestId,
      uid,
      detectedRole: 'verified_token',
      operation: `REPLAY_GUARD:${req.method}:${req.path}`,
      errorCode: check.errorCode,
      httpStatus: check.httpStatus,
      message: check.error,
    });
    res.status(check.httpStatus).json({
      error: check.error,
      code: check.errorCode,
      requestId,
      diagnostic,
    });
    return;
  }

  next();
}

export function beginApprovalDecision(
  approvalId: string
): { allowed: true } | { allowed: false; errorCode: string; reason: string } {
  const finalized = processedApprovals.get(approvalId);
  if (finalized) {
    return {
      allowed: false,
      errorCode: 'APPROVAL_REPLAY_BLOCKED',
      reason: `Approval "${approvalId}" was already finalized as "${finalized.status}" and cannot be replayed.`,
    };
  }
  if (inFlightApprovals.has(approvalId)) {
    return {
      allowed: false,
      errorCode: 'APPROVAL_IN_FLIGHT',
      reason: `Approval "${approvalId}" is currently being processed. Concurrent replay blocked.`,
    };
  }
  inFlightApprovals.add(approvalId);
  return { allowed: true };
}

export function completeApprovalDecision(
  approvalId: string,
  status: 'approved' | 'rejected' | 'executed',
  decidedByUid: string
): void {
  inFlightApprovals.delete(approvalId);
  if (status === 'rejected' || status === 'executed') {
    processedApprovals.set(approvalId, {
      status,
      decidedByUid,
      decidedAt: Date.now(),
    });
  }
}

export function abortApprovalDecision(approvalId: string): void {
  inFlightApprovals.delete(approvalId);
}

export function resetReplayGuardForTesting(): void {
  usedNonces.clear();
  inFlightApprovals.clear();
  processedApprovals.clear();
}
