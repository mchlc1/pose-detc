export type PhotoCategory =
  | 'yoga'
  | 'sprint'
  | 'martial_arts'
  | 'dance'
  | 'strength'
  | 'api_import'
  | 'custom';

export type PhotoSourceType =
  | 'database_seed'
  | 'api_ingest'
  | 'external_api'
  | 'upload';

export interface PhotoDatabaseItem {
  id: string;
  title: string;
  category: PhotoCategory;
  sourceType: PhotoSourceType;
  imageUrl: string;
  externalRef?: string;
  createdAt: string;
  isSeed?: boolean;
}

export interface PoseLandmarkPoint {
  index: number;
  name: string;
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface PoseBiomechanics {
  leftKneeAngle: number | null;
  rightKneeAngle: number | null;
  leftElbowAngle: number | null;
  rightElbowAngle: number | null;
  leftHipAngle: number | null;
  rightHipAngle: number | null;
  torsoTiltDeg: number | null;
  shoulderSymmetry: number | null;
}

export interface GeneratedSkeletonResult {
  photoId: string;
  photoTitle: string;
  imageUrl: string;
  poseLabel: string;
  modelName: string;
  confidence: number;
  processingMs: number;
  landmarkCount: number;
  landmarks: PoseLandmarkPoint[];
  metrics: PoseBiomechanics;
  imageWidth: number;
  imageHeight: number;
}

export interface StoredPoseRecord {
  id: string;
  ownerId: string;
  photoId: string;
  photoTitle: string;
  imageUrl: string;
  poseLabel: string;
  modelName: string;
  confidence: number;
  processingMs: number;
  landmarkCount: number;
  landmarks: PoseLandmarkPoint[];
  metrics: PoseBiomechanics;
  notes?: string;
  status: 'verified' | 'archived';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ApiConnectorRecord {
  id: string;
  ownerId: string;
  name: string;
  endpointUrl: string;
  authHeaderName?: string;
  status: 'active' | 'archived';
  createdAt?: unknown;
  updatedAt?: unknown;
}
