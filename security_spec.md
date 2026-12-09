# Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: All unmatched paths in Firestore are denied for read and write.
2. **Verified Owner Isolation**: Every `users/{userId}`, `photoSources/{photoId}`, `poses/{poseId}`, and `apiConnectors/{connectorId}` document is strictly scoped to the verified authenticated owner (`request.auth.uid == resource.data.ownerId` / `userId` and `request.auth.token.email_verified == true`).
3. **Referential & Immutable Ownership**: `ownerId` and `createdAt` are immutable on update; `createdAt` and `updatedAt` must equal `request.time`.
4. **Bounded Payloads**: Every string enforces `.size()` bounds (`title <= 120`, `imageUrl <= 1000`, `notes <= 500`), and `landmarks` array on `poses` is strictly bounded to `1..33` map items.
5. **Terminal State Lock**: Once `status` becomes `'archived'`, further client updates are blocked.
6. **No Client Role Escalation or Secret Storage**: `apiConnectors` never store secret tokens or API keys in Firestore.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Denied)
1. **Unauthenticated Write**: Create `poses/pose_1` with `request.auth == null` -> DENIED.
2. **Unverified Email Write**: Create `poses/pose_1` with `email_verified: false` -> DENIED.
3. **Identity Spoofing**: Create `poses/pose_2` with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"` -> DENIED.
4. **Shadow Field Injection**: Create `poses/pose_3` with valid fields plus `"isAdmin": true` -> DENIED (`hasOnly` check).
5. **Cross-Tenant Read/List**: List `poses` without `where('ownerId', '==', auth.uid)` or get another user's doc -> DENIED.
6. **Owner Hijack Update**: Update `poses/pose_1` changing `ownerId` -> DENIED.
7. **Timestamp Forgery**: Create `photoSources/p1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> DENIED.
8. **ID Poisoning**: Create `poses/` with a 200-char invalid document ID containing `$` or `/` -> DENIED (`isValidId`).
9. **Array Overflow (Denial of Wallet)**: Create `poses/pose_4` with `landmarks` containing 34+ items -> DENIED.
10. **Array Type Poisoning**: Create `poses/pose_5` with `landmarks: ["not_a_map"]` -> DENIED (`landmarks[0] is map`).
11. **Terminal State Bypass**: Update a `poses` document whose `existing().status == 'archived'` -> DENIED.
12. **PII Leak on Users**: Read `users/victim_uid` as `"attacker_uid"` -> DENIED.
