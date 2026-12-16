import { FIREBASE_CONFIG } from './config.ts';

const RESOURCE_PREFIX = `projects/${FIREBASE_CONFIG.projectId}/databases/${FIREBASE_CONFIG.firestoreDatabaseId}`;
const BASE_DOC_PATH = `${RESOURCE_PREFIX}/documents`;
const REST_ROOT = `https://firestore.googleapis.com/v1/${BASE_DOC_PATH}`;
const API_KEY_QS = `key=${encodeURIComponent(FIREBASE_CONFIG.apiKey)}`;
const REQUEST_PARAMS_HEADER = `project_id=${encodeURIComponent(FIREBASE_CONFIG.projectId)}&database_id=${encodeURIComponent(FIREBASE_CONFIG.firestoreDatabaseId)}`;

export type FirestoreOperation = 'GET' | 'LIST' | 'QUERY' | 'CREATE' | 'UPDATE';

export interface ClientMutation {
  op: 'set' | 'update';
  collection: string;
  docId: string;
  data: Record<string, unknown>;
  serverTimeFields: string[];
}

export class FirestoreRestError extends Error {
  readonly operation: FirestoreOperation;
  readonly collection: string;
  readonly docId?: string;
  readonly errorCode: string;
  readonly httpStatus: number;
  readonly rawMessage: string;

  constructor(params: {
    operation: FirestoreOperation;
    collection: string;
    docId?: string;
    errorCode: string;
    httpStatus: number;
    rawMessage: string;
  }) {
    const target = params.docId ? `${params.collection}/${params.docId}` : params.collection;
    super(`${params.errorCode}: ${params.rawMessage} (${params.operation} ${target})`);
    this.name = 'FirestoreRestError';
    this.operation = params.operation;
    this.collection = params.collection;
    this.docId = params.docId;
    this.errorCode = params.errorCode;
    this.httpStatus = params.httpStatus;
    this.rawMessage = params.rawMessage;
  }
}

export function isPermissionDeniedError(err: unknown): err is FirestoreRestError {
  return (
    err instanceof FirestoreRestError &&
    (err.errorCode === 'PERMISSION_DENIED' || err.httpStatus === 403)
  );
}

type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

interface FirestoreRestDoc {
  name: string;
  fields?: Record<string, FirestoreRestValue>;
  createTime?: string;
  updateTime?: string;
}

function buildFirestoreHeaders(idToken: string, isJson = true): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
    'google-cloud-resource-prefix': RESOURCE_PREFIX,
    'x-goog-request-params': REQUEST_PARAMS_HEADER,
    'X-Goog-Api-Client': 'gl-js/ fire/13.5.0_lite',
    'X-Firebase-GMPID': FIREBASE_CONFIG.appId,
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export function toFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function fromFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function parseDoc<T extends Record<string, unknown>>(doc: FirestoreRestDoc): T & { id: string } {
  const segments = doc.name.split('/');
  const id = segments[segments.length - 1] || '';
  const data: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    data[k] = fromFirestoreValue(v);
  }
  return data as T & { id: string };
}

async function throwFirestoreRestError(
  res: Response,
  operation: FirestoreOperation,
  collection: string,
  docId?: string
): Promise<never> {
  let errorCode = `HTTP_${res.status}`;
  let rawMessage = `Firestore ${operation} failed on ${docId ? `${collection}/${docId}` : collection}`;

  try {
    const parsed = (await res.json()) as
      | { error?: { message?: string; status?: string } }
      | Array<{ error?: { message?: string; status?: string } }>;
    const errObj = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
    if (errObj?.status) {
      errorCode = String(errObj.status);
    }
    if (errObj?.message) {
      rawMessage = String(errObj.message);
    }
  } catch {
    // ignore JSON parse errors
  }

  throw new FirestoreRestError({
    operation,
    collection,
    docId,
    errorCode,
    httpStatus: res.status,
    rawMessage,
  });
}

export const VALID_DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export const ALLOWED_COLLECTIONS = new Set([
  'users',
  'leads',
  'clients',
  'projects',
  'aiAgents',
  'activityLogs',
  'notifications',
  'companySettings',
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

export function assertValidCollection(collection: string): void {
  if (!ALLOWED_COLLECTIONS.has(collection)) {
    throw new FirestoreRestError({
      operation: 'GET',
      collection: String(collection).slice(0, 64),
      errorCode: 'INVALID_COLLECTION',
      httpStatus: 400,
      rawMessage: `Collection "${String(collection).slice(0, 64)}" is not in the Motionexa allowlist.`,
    });
  }
}

export function assertValidDocId(collection: string, docId: string, operation: FirestoreOperation): void {
  if (!VALID_DOC_ID_REGEX.test(docId)) {
    throw new FirestoreRestError({
      operation,
      collection,
      docId: String(docId).slice(0, 64),
      errorCode: 'INVALID_DOCUMENT_ID',
      httpStatus: 400,
      rawMessage: `Invalid Firestore document ID for ${collection}. Only alphanumeric, underscore, and hyphen characters (1-128 chars) are allowed.`,
    });
  }
}

export async function fsGetDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  idToken: string
): Promise<(T & { id: string }) | null> {
  assertValidCollection(collection);
  assertValidDocId(collection, docId, 'GET');
  const docName = `${BASE_DOC_PATH}/${collection}/${docId}`;
  const res = await fetch(`${REST_ROOT}:batchGet?${API_KEY_QS}`, {
    method: 'POST',
    headers: buildFirestoreHeaders(idToken, true),
    body: JSON.stringify({
      documents: [docName],
    }),
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    await throwFirestoreRestError(res, 'GET', collection, docId);
  }

  const rows = (await res.json()) as Array<{
    found?: FirestoreRestDoc;
    missing?: string;
  }>;
  const first = rows[0];
  if (!first || !first.found) {
    return null;
  }
  return parseDoc<T>(first.found);
}

export async function fsListCollection<T extends Record<string, unknown>>(
  collection: string,
  idToken: string,
  pageSize = 100
): Promise<Array<T & { id: string }>> {
  assertValidCollection(collection);
  const res = await fetch(`${REST_ROOT}:runQuery?${API_KEY_QS}`, {
    method: 'POST',
    headers: buildFirestoreHeaders(idToken, true),
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        limit: Math.min(100, Math.max(1, pageSize)),
      },
    }),
  });

  if (!res.ok) {
    await throwFirestoreRestError(res, 'LIST', collection);
  }

  const rows = (await res.json()) as Array<{ document?: FirestoreRestDoc }>;
  return rows.filter((r) => Boolean(r.document)).map((r) => parseDoc<T>(r.document!));
}

export async function fsQueryWhereEquals<T extends Record<string, unknown>>(
  collection: string,
  fieldPath: string,
  value: string,
  idToken: string,
  limitCount = 100
): Promise<Array<T & { id: string }>> {
  assertValidCollection(collection);
  const res = await fetch(`${REST_ROOT}:runQuery?${API_KEY_QS}`, {
    method: 'POST',
    headers: buildFirestoreHeaders(idToken, true),
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: 'EQUAL',
            value: { stringValue: value },
          },
        },
        limit: Math.min(100, Math.max(1, limitCount)),
      },
    }),
  });

  if (!res.ok) {
    await throwFirestoreRestError(res, 'QUERY', collection);
  }

  const rows = (await res.json()) as Array<{ document?: FirestoreRestDoc }>;
  return rows.filter((r) => Boolean(r.document)).map((r) => parseDoc<T>(r.document!));
}

export async function fsCreateDoc(
  collection: string,
  docId: string,
  fieldsObj: Record<string, unknown>,
  serverTimeFields: string[],
  idToken: string
): Promise<void> {
  assertValidCollection(collection);
  assertValidDocId(collection, docId, 'CREATE');
  const docName = `${BASE_DOC_PATH}/${collection}/${docId}`;
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(fieldsObj)) {
    fields[k] = toFirestoreValue(v);
  }

  const body = {
    writes: [
      {
        update: {
          name: docName,
          fields,
        },
        updateTransforms: serverTimeFields.map((fieldPath) => ({
          fieldPath,
          setToServerValue: 'REQUEST_TIME',
        })),
      },
    ],
  };

  const res = await fetch(`${REST_ROOT}:commit?${API_KEY_QS}`, {
    method: 'POST',
    headers: buildFirestoreHeaders(idToken, true),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    await throwFirestoreRestError(res, 'CREATE', collection, docId);
  }
}

export async function fsPatchDoc(
  collection: string,
  docId: string,
  fieldsObj: Record<string, unknown>,
  serverTimeFields: string[],
  idToken: string
): Promise<void> {
  assertValidCollection(collection);
  assertValidDocId(collection, docId, 'UPDATE');
  const docName = `${BASE_DOC_PATH}/${collection}/${docId}`;
  const fields: Record<string, FirestoreRestValue> = {};
  const fieldPaths: string[] = [];
  for (const [k, v] of Object.entries(fieldsObj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
      fieldPaths.push(k);
    }
  }

  const body = {
    writes: [
      {
        update: {
          name: docName,
          fields,
        },
        updateMask: { fieldPaths },
        currentDocument: { exists: true },
        updateTransforms: serverTimeFields.map((fieldPath) => ({
          fieldPath,
          setToServerValue: 'REQUEST_TIME',
        })),
      },
    ],
  };

  const res = await fetch(`${REST_ROOT}:commit?${API_KEY_QS}`, {
    method: 'POST',
    headers: buildFirestoreHeaders(idToken, true),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    await throwFirestoreRestError(res, 'UPDATE', collection, docId);
  }
}

export function sanitizeStr(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

export function clampNum(value: unknown, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

export function makeSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}
