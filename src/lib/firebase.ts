import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  ApiConnectorRecord,
  GeneratedSkeletonResult,
  PhotoDatabaseItem,
  StoredPoseRecord,
} from '../types/pose';

const app = initializeApp(firebaseConfig);
export const db = getFirestoreInstance();
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

function getFirestoreInstance() {
  // Imported lazily via getFirestore to guarantee explicit databaseId binding
  return getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

import { getFirestore } from 'firebase/firestore';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  await ensureUserProfile(result.user);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

function clampString(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function toValidDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const displayName = clampString(user.displayName || user.email?.split('@')[0], 'User', 120);
    const email = clampString(user.email, 'user@example.com', 160);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePoseToFirestore(
  uid: string,
  result: GeneratedSkeletonResult,
  notes?: string
): Promise<string> {
  const path = 'poses';
  try {
    const cleanLandmarks = result.landmarks.slice(0, 33).map((lm) => ({
      index: Number(lm.index),
      name: clampString(lm.name, `joint_${lm.index}`, 40),
      x: Number(lm.x.toFixed(5)),
      y: Number(lm.y.toFixed(5)),
      z: Number(lm.z.toFixed(5)),
      visibility: Number(Math.max(0, Math.min(1, lm.visibility)).toFixed(4)),
    }));

    const payload: Record<string, unknown> = {
      ownerId: uid,
      photoId: toValidDocId(result.photoId),
      photoTitle: clampString(result.photoTitle, 'Untitled Photo', 120),
      imageUrl: clampString(result.imageUrl, '/src/assets/images/pose_yoga_warrior_1796799104512.jpg', 1000),
      poseLabel: clampString(result.poseLabel, 'Detected Pose', 120),
      modelName: clampString(result.modelName, 'MediaPipe PoseLandmarker Lite', 80),
      confidence: Number(Math.max(0, Math.min(1, result.confidence)).toFixed(4)),
      processingMs: Math.max(0, Math.min(600000, Math.round(result.processingMs))),
      landmarkCount: Math.max(1, Math.min(33, cleanLandmarks.length)),
      landmarks: cleanLandmarks,
      metrics: {
        leftKneeAngle: result.metrics.leftKneeAngle,
        rightKneeAngle: result.metrics.rightKneeAngle,
        leftElbowAngle: result.metrics.leftElbowAngle,
        rightElbowAngle: result.metrics.rightElbowAngle,
        leftHipAngle: result.metrics.leftHipAngle,
        rightHipAngle: result.metrics.rightHipAngle,
        torsoTiltDeg: result.metrics.torsoTiltDeg,
        shoulderSymmetry: result.metrics.shoulderSymmetry,
      },
      status: 'verified',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (notes && notes.trim().length > 0) {
      payload.notes = clampString(notes, '', 500);
    }

    const docRef = await addDoc(collection(db, path), payload);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listUserPosesFromFirestore(uid: string): Promise<StoredPoseRecord[]> {
  const path = 'poses';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<StoredPoseRecord, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updatePoseMetadataInFirestore(
  poseId: string,
  poseLabel: string,
  notes: string
): Promise<void> {
  const path = `poses/${poseId}`;
  try {
    await updateDoc(doc(db, 'poses', poseId), {
      poseLabel: clampString(poseLabel, 'Detected Pose', 120),
      notes: clampString(notes, '', 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function archivePoseInFirestore(poseId: string): Promise<void> {
  const path = `poses/${poseId}`;
  try {
    await updateDoc(doc(db, 'poses', poseId), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePoseFromFirestore(poseId: string): Promise<void> {
  const path = `poses/${poseId}`;
  try {
    await deleteDoc(doc(db, 'poses', poseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function registerPhotoSourceInFirestore(
  uid: string,
  photo: PhotoDatabaseItem,
  status: 'pending' | 'processed' = 'pending'
): Promise<void> {
  const safeId = toValidDocId(photo.id);
  const path = `photoSources/${safeId}`;
  try {
    const ref = doc(db, 'photoSources', safeId);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      const payload: Record<string, unknown> = {
        ownerId: uid,
        title: clampString(photo.title, 'Database Photo', 120),
        category: photo.category,
        sourceType: photo.sourceType,
        imageUrl: clampString(photo.imageUrl, '', 1000),
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photo.externalRef) {
        payload.externalRef = clampString(photo.externalRef, '', 200);
      }
      await setDoc(ref, payload);
    } else if (existing.data()?.status !== 'archived') {
      await updateDoc(ref, {
        status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listApiConnectorsFromFirestore(
  uid: string
): Promise<ApiConnectorRecord[]> {
  const path = 'apiConnectors';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ApiConnectorRecord, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveApiConnectorToFirestore(
  uid: string,
  name: string,
  endpointUrl: string,
  authHeaderName?: string
): Promise<string> {
  const path = 'apiConnectors';
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      name: clampString(name, 'External Photo API', 80),
      endpointUrl: clampString(endpointUrl, '', 500),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (authHeaderName && authHeaderName.trim()) {
      payload.authHeaderName = clampString(authHeaderName, '', 64);
    }
    const ref = await addDoc(collection(db, path), payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteApiConnectorFromFirestore(connectorId: string): Promise<void> {
  const path = `apiConnectors/${connectorId}`;
  try {
    await deleteDoc(doc(db, 'apiConnectors', connectorId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
