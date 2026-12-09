/**
 * Security Rules Verification Spec (Dirty Dozen Adversarial Payloads)
 * Intended for validation against @firebase/rules-unit-testing in CI/emulator environments.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  collection: 'users' | 'photoSources' | 'poses' | 'apiConnectors';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actorUid: string | null;
  emailVerified: boolean;
  docId: string;
  payload?: Record<string, unknown>;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Unauthenticated pose creation',
    collection: 'poses',
    operation: 'create',
    actorUid: null,
    emailVerified: false,
    docId: 'pose_unauth_1',
    payload: { ownerId: 'user_a', poseLabel: 'Squat' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Unverified email pose creation',
    collection: 'poses',
    operation: 'create',
    actorUid: 'user_a',
    emailVerified: false,
    docId: 'pose_unverified_1',
    payload: { ownerId: 'user_a', poseLabel: 'Squat' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Identity spoofing on ownerId',
    collection: 'poses',
    operation: 'create',
    actorUid: 'attacker_uid',
    emailVerified: true,
    docId: 'pose_spoof_1',
    payload: { ownerId: 'victim_uid', poseLabel: 'Warrior II' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Shadow field injection (isAdmin)',
    collection: 'poses',
    operation: 'create',
    actorUid: 'attacker_uid',
    emailVerified: true,
    docId: 'pose_shadow_1',
    payload: { ownerId: 'attacker_uid', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Cross-tenant list query scraping',
    collection: 'poses',
    operation: 'list',
    actorUid: 'attacker_uid',
    emailVerified: true,
    docId: '',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Owner hijack update attempt',
    collection: 'poses',
    operation: 'update',
    actorUid: 'attacker_uid',
    emailVerified: true,
    docId: 'pose_existing_victim',
    payload: { ownerId: 'attacker_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Client-forged createdAt timestamp',
    collection: 'photoSources',
    operation: 'create',
    actorUid: 'user_a',
    emailVerified: true,
    docId: 'photo_forged_time',
    payload: { ownerId: 'user_a', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Document ID poisoning (>128 chars or invalid chars)',
    collection: 'poses',
    operation: 'create',
    actorUid: 'user_a',
    emailVerified: true,
    docId: 'bad$id_' + 'x'.repeat(150),
    payload: { ownerId: 'user_a' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Landmarks array overflow (>33 keypoints)',
    collection: 'poses',
    operation: 'create',
    actorUid: 'user_a',
    emailVerified: true,
    docId: 'pose_overflow_1',
    payload: {
      ownerId: 'user_a',
      landmarks: Array.from({ length: 34 }, (_, i) => ({ index: i, x: 0.5, y: 0.5, z: 0, visibility: 1 })),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Landmarks array element type poisoning',
    collection: 'poses',
    operation: 'create',
    actorUid: 'user_a',
    emailVerified: true,
    docId: 'pose_type_poison_1',
    payload: {
      ownerId: 'user_a',
      landmarks: ['invalid_string_entry'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Terminal archived state mutation attempt',
    collection: 'poses',
    operation: 'update',
    actorUid: 'user_a',
    emailVerified: true,
    docId: 'pose_archived_1',
    payload: { poseLabel: 'Mutated After Archive' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'PII read across users collection',
    collection: 'users',
    operation: 'get',
    actorUid: 'attacker_uid',
    emailVerified: true,
    docId: 'victim_uid',
    expected: 'PERMISSION_DENIED',
  },
];
