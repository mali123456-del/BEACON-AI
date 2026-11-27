# BEACON Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity & Ownership**: Every top-level document (`projects`, `conversations`, `agents`, `knowledge_folders`, `knowledge_docs`, `tasks`, `crawl_jobs`, `audit_logs`) MUST carry `ownerId == request.auth.uid` on creation and preserve `ownerId` immutably on update.
2. **Verified Auth**: Every write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Subcollection Master Gate**: Messages under `/conversations/{conversationId}/messages/{messageId}` and chunks under `/knowledge_docs/{docId}/chunks/{chunkId}` require `exists()` and ownership (`ownerId == request.auth.uid`) on the parent document.
4. **Immutable Audit Trail**: `/audit_logs/{logId}` is append-only (no `update`, no `delete`).
5. **Terminal State Locking**: Tasks/workflows reaching `completed` or `cancelled` cannot be transitioned back or modified via client updates.
6. **Temporal Integrity**: `createdAt` and `updatedAt` MUST equal `request.time`.
7. **ID & Boundary Enforcement**: All path IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string/list field enforces explicit `.size()` limits.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Read `/projects/p1` with `auth: null`.
2. **Cross-Tenant List**: `list` `/projects` without filtering `ownerId == request.auth.uid` (or reading another user's doc).
3. **Identity Spoofing on Create**: Create `/projects/p2` with `ownerId: "victim-uid"` while authenticated as `"attacker-uid"`.
4. **Unverified Email Write**: Create `/agents/a1` with `email_verified: false`.
5. **Shadow / Ghost Field Injection**: Create `/projects/p3` with extra `"isAdmin": true` key.
6. **ID Poisoning**: Create `/projects/invalid$id*with/../../chars` or >128-char ID.
7. **Orphan Subcollection Write**: Create `/conversations/missing_conv/messages/m1` when parent conversation does not exist.
8. **Cross-Owner Subcollection Write**: Create `/conversations/victim_conv/messages/m1` owned by another user.
9. **Immutable Owner Mutation**: Update `/projects/p1` changing `ownerId` to another UID.
10. **Client Timestamp Forgery**: Create `/tasks/t1` with `createdAt` set to a past date instead of `request.time`.
11. **Terminal State Bypass**: Update `/tasks/t_completed` (status `completed`) back to `running`.
12. **Audit Log Tampering**: Update or delete `/audit_logs/log1`.
