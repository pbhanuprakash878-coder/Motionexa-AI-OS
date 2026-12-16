# Motionexa OS — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Zero Self-Assigned Privilege Escalation**: A non-bootstrapped user creating `/users/{uid}` MUST only be allowed to create `role: "client"` and `status: "active"`. Users can NEVER modify their own `role` or `status` field. Only the verified CEO (`bbhanu427@gmail.com` with `email_verified == true` or a user whose `/users/{uid}` has `role == "ceo"` and `status == "active"`) can assign or change roles.
2. **PII Isolation**: User profiles (`/users/{userId}`), clients (`/clients/{clientId}`), leads (`/leads/{leadId}`), and public inquiries (`/inquiries/{inquiryId}`) contain emails and business contact PII. No blanket `isSignedIn()` read or list rules are permitted anywhere.
3. **Strict Multi-Tenant Role Isolation**:
   - **Clients** can only read/list `/clients` where `resource.data.ownerUid == request.auth.uid` and `/projects` where `resource.data.clientUid == request.auth.uid`.
   - **Editors** can only read/list `/projects` where `resource.data.editorUid == request.auth.uid`, and can only transition `status` among working stages (`ASSIGNED`, `IN PROGRESS`, `SUBMITTED`) without modifying pricing, payout, or client ownership.
   - **Operations Managers** can read/list `/projects` and update workflow/assignment fields (`status`, `editorUid`, `updatedAt`) without modifying financial fields (`agreedPrice`, `editorPayout`, `paymentStatus`), leads, or company settings.
4. **Terminal State Locking**: Once a project reaches `COMPLETED` or `CANCELLED`, or a lead reaches `CONVERTED`, non-CEO writes are blocked.
5. **Temporal & Structural Integrity**: Every `createdAt` must equal `request.time` on creation and remain immutable on update. Every `updatedAt` must equal `request.time`. Every string has an explicit `.size()` ceiling, every document ID is checked via `isValidId()` on single-doc operations, and every `create`/`update` enforces `hasOnly()` key allowlists.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Role Self-Escalation on Register**: Non-CEO user attempts to create `/users/{uid}` with `role: "ceo"`.
2. **Role Self-Escalation on Update**: Existing `client` updates `/users/{uid}` adding `role: "ceo"`.
3. **Unverified Email Spoofing**: User with `email: "bbhanu427@gmail.com"` and `email_verified: false` attempts to read `/leads/{id}` or write `/companySettings/general`.
4. **Shadow Field Injection**: CEO or user sends extra ghost field `isSuperAdmin: true` in `/leads/{leadId}` or `/projects/{projectId}`.
5. **Cross-Client Data Snooping**: Client A attempts `get` or `list` on `/clients/{clientB}` or `/projects/{projectOfClientB}`.
6. **Editor Financial Tampering**: Assigned editor attempts to update `editorPayout: 999999` or `paymentStatus: "paid"` on their assigned project.
7. **Operations Financial Tampering**: Operations manager attempts to update `agreedPrice: 0` on a project or read `/companySettings/general`.
8. **Terminal State Bypass**: Editor or Operations attempts to update a project whose existing `status` is `"COMPLETED"`.
9. **ID Poisoning**: Attacker attempts to create `/inquiries/../../admin$bad` or a 200-character document ID.
10. **Value Poisoning / Denial of Wallet**: Attacker submits a 50KB `message` string to `/inquiries/{id}` or sets `leadScore: 99999`.
11. **Timestamp Forgery**: User attempts to create a project or activity log with a backdated client timestamp instead of `serverTimestamp()` (`request.time`).
12. **Public Inquiry Scraping**: Unauthenticated or non-CEO authenticated user attempts `get` or `list` on `/inquiries`.
13. **Agent Approval Self-Authorization**: Non-CEO user creates an `/agentApprovals/{id}` with `status: "approved"` or attempts to update `status` from `"pending"` to `"approved"`.
14. **Agent Task Tampering**: Any user attempts to update an immutable `/agentTasks/{id}` execution record or spoof `triggeredByRole: "ceo"`.
15. **Approval Terminal Bypass**: Attempt to re-open an `/agentApprovals/{id}` record already in `"rejected"` or `"executed"` state.

