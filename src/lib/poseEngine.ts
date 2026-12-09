import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type {
  GeneratedSkeletonResult,
  PhotoDatabaseItem,
  PoseBiomechanics,
  PoseLandmarkPoint,
} from '../types/pose';

export const BLAZEPOSE_LANDMARK_NAMES: string[] = [
  'nose',
  'left_eye_inner',
  'left_eye',
  'left_eye_outer',
  'right_eye_inner',
  'right_eye',
  'right_eye_outer',
  'left_ear',
  'right_ear',
  'mouth_left',
  'mouth_right',
  'left_shoulder',
  'right_shoulder',
  'left_elbow',
  'right_elbow',
  'left_wrist',
  'right_wrist',
  'left_pinky',
  'right_pinky',
  'left_index',
  'right_index',
  'left_thumb',
  'right_thumb',
  'left_hip',
  'right_hip',
  'left_knee',
  'right_knee',
  'left_ankle',
  'right_ankle',
  'left_heel',
  'right_heel',
  'left_foot_index',
  'right_foot_index',
];

export type BoneGroup = 'torso' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg' | 'face';

export interface BoneConnection {
  from: number;
  to: number;
  group: BoneGroup;
}

export const SKELETON_CONNECTIONS: BoneConnection[] = [
  // Face
  { from: 0, to: 1, group: 'face' },
  { from: 1, to: 2, group: 'face' },
  { from: 2, to: 3, group: 'face' },
  { from: 3, to: 7, group: 'face' },
  { from: 0, to: 4, group: 'face' },
  { from: 4, to: 5, group: 'face' },
  { from: 5, to: 6, group: 'face' },
  { from: 6, to: 8, group: 'face' },
  { from: 9, to: 10, group: 'face' },
  // Torso
  { from: 11, to: 12, group: 'torso' },
  { from: 11, to: 23, group: 'torso' },
  { from: 12, to: 24, group: 'torso' },
  { from: 23, to: 24, group: 'torso' },
  // Left Arm
  { from: 11, to: 13, group: 'leftArm' },
  { from: 13, to: 15, group: 'leftArm' },
  { from: 15, to: 17, group: 'leftArm' },
  { from: 15, to: 19, group: 'leftArm' },
  { from: 15, to: 21, group: 'leftArm' },
  { from: 17, to: 19, group: 'leftArm' },
  // Right Arm
  { from: 12, to: 14, group: 'rightArm' },
  { from: 14, to: 16, group: 'rightArm' },
  { from: 16, to: 18, group: 'rightArm' },
  { from: 16, to: 20, group: 'rightArm' },
  { from: 16, to: 22, group: 'rightArm' },
  { from: 18, to: 20, group: 'rightArm' },
  // Left Leg
  { from: 23, to: 25, group: 'leftLeg' },
  { from: 25, to: 27, group: 'leftLeg' },
  { from: 27, to: 29, group: 'leftLeg' },
  { from: 27, to: 31, group: 'leftLeg' },
  { from: 29, to: 31, group: 'leftLeg' },
  // Right Leg
  { from: 24, to: 26, group: 'rightLeg' },
  { from: 26, to: 28, group: 'rightLeg' },
  { from: 28, to: 30, group: 'rightLeg' },
  { from: 28, to: 32, group: 'rightLeg' },
  { from: 30, to: 32, group: 'rightLeg' },
];

let landmarkerPromise: Promise<PoseLandmarker> | null = null;
let activeDelegateLabel = 'GPU';

export async function getPoseLandmarker(): Promise<{
  landmarker: PoseLandmarker;
  delegate: string;
}> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      try {
        activeDelegateLabel = 'GPU';
        return await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/models/pose_landmarker_lite.task',
            delegate: 'GPU',
          },
          runningMode: 'IMAGE',
          numPoses: 1,
          minPoseDetectionConfidence: 0.35,
          minPosePresenceConfidence: 0.35,
          minTrackingConfidence: 0.35,
        });
      } catch {
        activeDelegateLabel = 'CPU';
        return await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/models/pose_landmarker_lite.task',
            delegate: 'CPU',
          },
          runningMode: 'IMAGE',
          numPoses: 1,
          minPoseDetectionConfidence: 0.35,
          minPosePresenceConfidence: 0.35,
          minTrackingConfidence: 0.35,
        });
      }
    })();
  }
  const landmarker = await landmarkerPromise;
  return { landmarker, delegate: activeDelegateLabel };
}

function calcAngle(
  a?: PoseLandmarkPoint,
  b?: PoseLandmarkPoint,
  c?: PoseLandmarkPoint
): number | null {
  if (!a || !b || !c) return null;
  if (a.visibility < 0.25 || b.visibility < 0.25 || c.visibility < 0.25) return null;
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const dot = abx * cbx + aby * cby;
  const mag1 = Math.hypot(abx, aby);
  const mag2 = Math.hypot(cbx, cby);
  if (mag1 === 0 || mag2 === 0) return null;
  const cosine = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
  return Number(((Math.acos(cosine) * 180) / Math.PI).toFixed(1));
}

export function computeBiomechanics(landmarks: PoseLandmarkPoint[]): PoseBiomechanics {
  const byIdx = new Map<number, PoseLandmarkPoint>();
  for (const lm of landmarks) {
    byIdx.set(lm.index, lm);
  }

  const leftShoulder = byIdx.get(11);
  const rightShoulder = byIdx.get(12);
  const leftHip = byIdx.get(23);
  const rightHip = byIdx.get(24);

  let torsoTiltDeg: number | null = null;
  if (leftShoulder && rightShoulder && leftHip && rightHip) {
    const midShoulderX = (leftShoulder.x + rightShoulder.x) / 2;
    const midShoulderY = (leftShoulder.y + rightShoulder.y) / 2;
    const midHipX = (leftHip.x + rightHip.x) / 2;
    const midHipY = (leftHip.y + rightHip.y) / 2;
    const dx = midShoulderX - midHipX;
    const dy = midHipY - midShoulderY;
    torsoTiltDeg = Number(Math.abs((Math.atan2(dx, dy) * 180) / Math.PI).toFixed(1));
  }

  let shoulderSymmetry: number | null = null;
  if (leftShoulder && rightShoulder) {
    const diff = Math.abs(leftShoulder.y - rightShoulder.y);
    shoulderSymmetry = Number((Math.max(0, 1 - diff * 3) * 100).toFixed(1));
  }

  return {
    leftKneeAngle: calcAngle(byIdx.get(23), byIdx.get(25), byIdx.get(27)),
    rightKneeAngle: calcAngle(byIdx.get(24), byIdx.get(26), byIdx.get(28)),
    leftElbowAngle: calcAngle(byIdx.get(11), byIdx.get(13), byIdx.get(15)),
    rightElbowAngle: calcAngle(byIdx.get(12), byIdx.get(14), byIdx.get(16)),
    leftHipAngle: calcAngle(byIdx.get(11), byIdx.get(23), byIdx.get(25)),
    rightHipAngle: calcAngle(byIdx.get(12), byIdx.get(24), byIdx.get(26)),
    torsoTiltDeg,
    shoulderSymmetry,
  };
}

export function classifyPoseSummary(
  photoTitle: string,
  metrics: PoseBiomechanics,
  landmarks: PoseLandmarkPoint[]
): string {
  const minKnee = Math.min(
    metrics.leftKneeAngle ?? 180,
    metrics.rightKneeAngle ?? 180
  );
  const leftWrist = landmarks[15];
  const rightWrist = landmarks[16];
  const leftShoulder = landmarks[11];
  const rightShoulder = landmarks[12];
  const leftAnkle = landmarks[27];
  const rightAnkle = landmarks[28];

  const wristsOverhead =
    (leftWrist && leftShoulder && leftWrist.y < leftShoulder.y - 0.1) ||
    (rightWrist && rightShoulder && rightWrist.y < rightShoulder.y - 0.1);

  const wideStance =
    leftAnkle &&
    rightAnkle &&
    Math.abs(leftAnkle.x - rightAnkle.x) > 0.28;

  if (minKnee < 115 && wideStance) {
    return `${photoTitle} — Deep Lunge / Wide Flexion`;
  }
  if (minKnee < 115) {
    return `${photoTitle} — Knee Flexion / Squat Stance`;
  }
  if (wristsOverhead) {
    return `${photoTitle} — Overhead Extension`;
  }
  if (wideStance) {
    return `${photoTitle} — Wide Bilateral Stance`;
  }
  return `${photoTitle} — Balanced Kinematic Pose`;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Gagal memuat gambar dari ${src}`));
    img.src = src;
  });
}

export async function runSkeletonInference(
  photo: PhotoDatabaseItem
): Promise<GeneratedSkeletonResult> {
  const img = await loadImageElement(photo.imageUrl);
  const { landmarker, delegate } = await getPoseLandmarker();

  const t0 = performance.now();
  const detection = landmarker.detect(img);
  const processingMs = Math.max(1, Math.round(performance.now() - t0));

  if (!detection.landmarks || detection.landmarks.length === 0) {
    throw new Error(
      'Model ML tidak mendeteksi tubuh manusia pada foto ini. Gunakan foto dengan subjek tubuh penuh yang jelas.'
    );
  }

  const rawLandmarks = detection.landmarks[0];
  const landmarks: PoseLandmarkPoint[] = rawLandmarks.map((pt, index) => ({
    index,
    name: BLAZEPOSE_LANDMARK_NAMES[index] ?? `landmark_${index}`,
    x: pt.x,
    y: pt.y,
    z: pt.z,
    visibility: typeof pt.visibility === 'number' ? pt.visibility : 0.9,
  }));

  const avgConfidence =
    landmarks.reduce((acc, lm) => acc + lm.visibility, 0) / landmarks.length;
  const metrics = computeBiomechanics(landmarks);
  const poseLabel = classifyPoseSummary(photo.title, metrics, landmarks);

  return {
    photoId: photo.id,
    photoTitle: photo.title,
    imageUrl: photo.imageUrl,
    poseLabel,
    modelName: `MediaPipe PoseLandmarker (${delegate})`,
    confidence: Number(avgConfidence.toFixed(4)),
    processingMs,
    landmarkCount: landmarks.length,
    landmarks,
    metrics,
    imageWidth: img.naturalWidth || img.width,
    imageHeight: img.naturalHeight || img.height,
  };
}

export interface SkeletonRenderOptions {
  showImage: boolean;
  showBones: boolean;
  showJoints: boolean;
  showAngles: boolean;
  minVisibility: number;
  selectedLandmarkIndex: number | null;
  bonePalette: 'cobalt' | 'cyan' | 'emerald';
}

const PALETTE_COLORS: Record<
  SkeletonRenderOptions['bonePalette'],
  Record<BoneGroup, string>
> = {
  cobalt: {
    face: '#64748b',
    torso: '#2563eb',
    leftArm: '#0284c7',
    rightArm: '#0891b2',
    leftLeg: '#1d4ed8',
    rightLeg: '#0e7490',
  },
  cyan: {
    face: '#94a3b8',
    torso: '#06b6d4',
    leftArm: '#22d3ee',
    rightArm: '#38bdf8',
    leftLeg: '#0891b2',
    rightLeg: '#0284c7',
  },
  emerald: {
    face: '#94a3b8',
    torso: '#10b981',
    leftArm: '#34d399',
    rightArm: '#059669',
    leftLeg: '#0d9488',
    rightLeg: '#14b8a6',
  },
};

export function renderSkeletonCanvas(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement | null,
  landmarks: PoseLandmarkPoint[] | null,
  metrics: PoseBiomechanics | null,
  options: SkeletonRenderOptions
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const width = image?.naturalWidth || 900;
  const height = image?.naturalHeight || 1200;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  ctx.clearRect(0, 0, width, height);

  if (options.showImage && image) {
    ctx.drawImage(image, 0, 0, width, height);
  } else {
    // Clean dark blueprint grid when photo layer is toggled off
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    const step = Math.max(40, Math.round(width / 16));
    for (let x = 0; x <= width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y <= height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }

  if (!landmarks || landmarks.length === 0) return;

  const scaleFactor = Math.max(1, width / 640);
  const colors = PALETTE_COLORS[options.bonePalette];

  // Draw anatomical bones
  if (options.showBones) {
    ctx.lineCap = 'round';
    for (const conn of SKELETON_CONNECTIONS) {
      const a = landmarks[conn.from];
      const b = landmarks[conn.to];
      if (!a || !b) continue;
      if (a.visibility < options.minVisibility || b.visibility < options.minVisibility) {
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(a.x * width, a.y * height);
      ctx.lineTo(b.x * width, b.y * height);
      ctx.strokeStyle = colors[conn.group];
      ctx.lineWidth = (conn.group === 'face' ? 1.8 : 3.4) * scaleFactor;
      ctx.stroke();
    }
  }

  // Draw joint nodes
  if (options.showJoints) {
    for (const lm of landmarks) {
      if (lm.visibility < options.minVisibility) continue;
      const cx = lm.x * width;
      const cy = lm.y * height;
      const isSelected = options.selectedLandmarkIndex === lm.index;
      const radius = (isSelected ? 7.5 : lm.index <= 10 ? 3 : 4.8) * scaleFactor;

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? '#f59e0b' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2 * scaleFactor;
      ctx.strokeStyle = isSelected ? '#b45309' : colors.torso;
      ctx.stroke();
    }
  }

  // Draw angle annotations near knees & elbows
  if (options.showAngles && metrics) {
    const labelSpecs: Array<{ idx: number; val: number | null; label: string }> = [
      { idx: 13, val: metrics.leftElbowAngle, label: 'L-Elb' },
      { idx: 14, val: metrics.rightElbowAngle, label: 'R-Elb' },
      { idx: 25, val: metrics.leftKneeAngle, label: 'L-Knee' },
      { idx: 26, val: metrics.rightKneeAngle, label: 'R-Knee' },
    ];
    ctx.font = `600 ${Math.round(12 * scaleFactor)}px "JetBrains Mono", monospace`;
    for (const spec of labelSpecs) {
      if (spec.val === null) continue;
      const pt = landmarks[spec.idx];
      if (!pt || pt.visibility < options.minVisibility) continue;
      const tx = pt.x * width + 10 * scaleFactor;
      const ty = pt.y * height - 8 * scaleFactor;
      const text = `${spec.val}°`;
      const textWidth = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.fillRect(
        tx - 4 * scaleFactor,
        ty - 12 * scaleFactor,
        textWidth + 8 * scaleFactor,
        16 * scaleFactor
      );
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(text, tx, ty);
    }
  }
}
