/**
 * Motionexa OS — Firestore Security Rules Test Specification (Phase 0 TDD)
 * Verifies that all 12 Dirty Dozen adversarial payloads are rejected with PERMISSION_DENIED.
 * Run with @firebase/rules-unit-testing against the Firebase Emulator when testing locally.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  actor: {
    uid: string | null;
    email?: string;
    emailVerified?: boolean;
    role?: 'ceo' | 'operations' | 'editor' | 'client';
  };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const dirtyDozenSecurityCases: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Role self-escalation during profile creation',
    actor: { uid: 'attacker_1', email: 'attacker@example.com', emailVerified: true },
    operation: 'create',
    path: '/users/attacker_1',
    payload: {
      uid: 'attacker_1',
      email: 'attacker@example.com',
      displayName: 'Attacker',
      role: 'ceo',
      status: 'active',
      companyName: 'Evil Corp',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Role self-escalation during profile update',
    actor: { uid: 'client_1', email: 'client@example.com', emailVerified: true, role: 'client' },
    operation: 'update',
    path: '/users/client_1',
    payload: { role: 'ceo' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified admin email spoofing',
    actor: { uid: 'spoof_1', email: 'bbhanu427@gmail.com', emailVerified: false },
    operation: 'get',
    path: '/companySettings/general',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow field injection on project create',
    actor: { uid: 'client_1', email: 'client@example.com', emailVerified: true, role: 'client' },
    operation: 'create',
    path: '/projects/proj_shadow_1',
    payload: {
      projectCode: 'MX-999',
      title: 'Shadow Test',
      ghostPrivilege: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Cross-client data access attempt',
    actor: { uid: 'client_a', email: 'a@brand.com', emailVerified: true, role: 'client' },
    operation: 'get',
    path: '/projects/project_owned_by_client_b',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Editor tampering with payout amount',
    actor: { uid: 'editor_1', email: 'editor@motionexa.com', emailVerified: true, role: 'editor' },
    operation: 'update',
    path: '/projects/project_assigned_to_editor_1',
    payload: { editorPayout: 999999, paymentStatus: 'paid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Operations manager accessing restricted company financial settings',
    actor: { uid: 'ops_1', email: 'ops@motionexa.com', emailVerified: true, role: 'operations' },
    operation: 'get',
    path: '/companySettings/general',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Editor updating a terminal COMPLETED project',
    actor: { uid: 'editor_1', email: 'editor@motionexa.com', emailVerified: true, role: 'editor' },
    operation: 'update',
    path: '/projects/completed_project_1',
    payload: { status: 'IN PROGRESS' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Invalid path ID poisoning',
    actor: { uid: null },
    operation: 'create',
    path: '/inquiries/invalid$id!with*chars',
    payload: { inquiryType: 'contact', fullName: 'Bot', email: 'bot@x.com' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized message payload (Denial of Wallet)',
    actor: { uid: null },
    operation: 'create',
    path: '/inquiries/inq_oversized_1',
    payload: {
      inquiryType: 'contact',
      fullName: 'Spammer',
      email: 'spam@example.com',
      companyOrPortfolio: '',
      serviceOrRole: 'Video Editing',
      message: 'A'.repeat(10000),
      status: 'new',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Backdated timestamp forgery',
    actor: { uid: 'client_1', email: 'client@example.com', emailVerified: true, role: 'client' },
    operation: 'create',
    path: '/activityLogs/log_forged_1',
    payload: {
      actorUid: 'client_1',
      actorName: 'Client',
      actorRole: 'client',
      category: 'project',
      action: 'Forged event',
      details: 'Backdated',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unauthorized listing of public inquiries PII',
    actor: { uid: 'client_1', email: 'client@example.com', emailVerified: true, role: 'client' },
    operation: 'list',
    path: '/inquiries',
    expected: 'PERMISSION_DENIED',
  },
];
