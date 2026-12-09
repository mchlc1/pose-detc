import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_FILE = path.resolve(DATA_DIR, 'ingested-photos.json');
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_INGESTED_PHOTOS = 60;

interface ServerPhotoItem {
  id: string;
  title: string;
  category: string;
  sourceType: 'database_seed' | 'api_ingest' | 'external_api' | 'upload';
  imageUrl: string;
  externalRef?: string;
  createdAt: string;
  isSeed?: boolean;
}

const SEED_PHOTOS: ServerPhotoItem[] = [
  {
    id: 'seed_yoga_warrior',
    title: 'Yoga Warrior II Alignment',
    category: 'yoga',
    sourceType: 'database_seed',
    imageUrl: '/src/assets/images/pose_yoga_warrior_1796799104512.jpg',
    externalRef: 'db-pose-001',
    createdAt: '2026-12-01T08:00:00.000Z',
    isSeed: true,
  },
  {
    id: 'seed_sprint_runner',
    title: 'Track Sprinter Mid-Stride',
    category: 'sprint',
    sourceType: 'database_seed',
    imageUrl: '/src/assets/images/pose_sprint_runner_1796799104755.jpg',
    externalRef: 'db-pose-002',
    createdAt: '2026-12-01T08:05:00.000Z',
    isSeed: true,
  },
  {
    id: 'seed_martial_arts',
    title: 'Martial Arts High Guard Knee',
    category: 'martial_arts',
    sourceType: 'database_seed',
    imageUrl: '/src/assets/images/pose_martial_arts_1796799105312.jpg',
    externalRef: 'db-pose-003',
    createdAt: '2026-12-01T08:10:00.000Z',
    isSeed: true,
  },
  {
    id: 'seed_dance_balance',
    title: 'Contemporary Arabesque Balance',
    category: 'dance',
    sourceType: 'database_seed',
    imageUrl: '/src/assets/images/pose_dance_balance_1796799106078.jpg',
    externalRef: 'db-pose-004',
    createdAt: '2026-12-01T08:15:00.000Z',
    isSeed: true,
  },
  {
    id: 'seed_biomech_squat',
    title: 'Biomechanics Deep Squat Form',
    category: 'strength',
    sourceType: 'database_seed',
    imageUrl: '/src/assets/images/pose_biomech_squat_1796799107284.jpg',
    externalRef: 'db-pose-005',
    createdAt: '2026-12-01T08:20:00.000Z',
    isSeed: true,
  },
];

const ALLOWED_CATEGORIES = new Set([
  'yoga',
  'sprint',
  'martial_arts',
  'dance',
  'strength',
  'api_import',
  'custom',
]);

async function ensureStorageDirs(): Promise<void> {
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
}

async function readIngestedPhotos(): Promise<ServerPhotoItem[]> {
  try {
    const raw = await fs.readFile(STORE_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ServerPhotoItem =>
        Boolean(item && typeof item.id === 'string' && typeof item.imageUrl === 'string')
    );
  } catch {
    return [];
  }
}

async function writeIngestedPhotos(items: ServerPhotoItem[]): Promise<void> {
  await ensureStorageDirs();
  await fs.writeFile(STORE_FILE, JSON.stringify(items.slice(0, MAX_INGESTED_PHOTOS), null, 2), 'utf-8');
}

function sanitizeText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().replace(/[\u0000-\u001F\u007F]/g, '');
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function sanitizeCategory(value: unknown, fallback: string): string {
  if (typeof value === 'string' && ALLOWED_CATEGORIES.has(value.trim())) {
    return value.trim();
  }
  return fallback;
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (!net.isIP(ip)) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const normalized = ip.toLowerCase().startsWith('::ffff:') ? ip.slice(7) : ip.toLowerCase();

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  // IPv6 checks
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('fe80:') || normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true;
  }
  return false;
}

async function validateExternalHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Blocked internal or loopback host.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error('Blocked private or loopback IP address.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(hostname, { all: true });
  if (!resolved.length) {
    throw new Error('Unable to resolve target hostname.');
  }
  for (const addr of resolved) {
    if (isPrivateOrBlockedIp(addr.address)) {
      throw new Error('Target hostname resolves to a private or blocked IP range.');
    }
  }

  return parsed;
}

function getExtensionFromMime(mime: string): string | null {
  const clean = mime.split(';')[0].trim().toLowerCase();
  if (clean === 'image/jpeg' || clean === 'image/jpg') return 'jpg';
  if (clean === 'image/png') return 'png';
  if (clean === 'image/webp') return 'webp';
  return null;
}

async function saveImageBuffer(buffer: Buffer, ext: string): Promise<string> {
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(`Image size must be between 1 byte and ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.`);
  }
  await ensureStorageDirs();
  const safeName = `pose_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, safeName);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid target upload path.');
  }
  await fs.writeFile(targetPath, buffer);
  return `/api/uploads/${safeName}`;
}

async function saveBase64Image(dataUrl: string): Promise<string> {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) {
    throw new Error('Unsupported base64 image format. Use JPEG, PNG, or WebP.');
  }
  const ext = getExtensionFromMime(match[1]);
  if (!ext) {
    throw new Error('Unsupported image MIME type.');
  }
  const buffer = Buffer.from(match[2], 'base64');
  return saveImageBuffer(buffer, ext);
}

async function fetchAndCacheExternalImage(rawUrl: string): Promise<string> {
  const parsed = await validateExternalHttpUrl(rawUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(parsed.toString(), {
      method: 'GET',
      signal: controller.signal,
      redirect: 'manual',
    });
    if (!response.ok) {
      throw new Error(`External image server returned HTTP ${response.status}.`);
    }
    const mime = response.headers.get('content-type') || '';
    const ext = getExtensionFromMime(mime);
    if (!ext) {
      throw new Error('External URL did not return a JPEG, PNG, or WebP image.');
    }
    const contentLen = Number(response.headers.get('content-length') || '0');
    if (contentLen > MAX_IMAGE_BYTES) {
      throw new Error('External image exceeds 6 MB size limit.');
    }
    const arrayBuf = await response.arrayBuffer();
    return await saveImageBuffer(Buffer.from(arrayBuf), ext);
  } finally {
    clearTimeout(timeout);
  }
}

function timingSafeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyIngestAuthorization(req: Request): boolean {
  const configuredKey = (process.env.INGEST_API_KEY || '').trim();
  if (!configuredKey) {
    return true;
  }

  const headerKey =
    (typeof req.headers['x-api-key'] === 'string' && req.headers['x-api-key'].trim()) ||
    '';
  if (headerKey && timingSafeMatch(headerKey, configuredKey)) {
    return true;
  }

  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && timingSafeMatch(bearer, configuredKey)) {
      return true;
    }
  }

  // Allow interactive same-origin SPA calls inside the web studio
  const clientHeader = req.headers['x-kinetikpose-client'];
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host || '';
  const originHeader = req.headers.origin || '';
  if (clientHeader === 'web' && typeof hostHeader === 'string' && hostHeader.length > 0) {
    if (!originHeader || originHeader.includes(hostHeader)) {
      return true;
    }
  }

  return false;
}

function calcAngle(
  a?: { x: number; y: number },
  b?: { x: number; y: number },
  c?: { x: number; y: number }
): number | null {
  if (!a || !b || !c) return null;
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

async function startServer(): Promise<void> {
  await ensureStorageDirs();
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'kinetikpose-backend',
      mlModel: 'MediaPipe PoseLandmarker Lite (33 Landmarks)',
      ingestKeyConfigured: Boolean((process.env.INGEST_API_KEY || '').trim()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/photos', async (_req: Request, res: Response) => {
    const ingested = await readIngestedPhotos();
    res.json({
      photos: [...ingested, ...SEED_PHOTOS],
      total: ingested.length + SEED_PHOTOS.length,
    });
  });

  app.get('/api/uploads/:filename', async (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_\-]+\.(jpg|jpeg|png|webp)$/.test(filename)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    try {
      await fs.access(targetPath);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(targetPath);
    } catch {
      res.status(404).json({ error: 'Uploaded image not found.' });
    }
  });

  app.post('/api/photos/upload', async (req: Request, res: Response) => {
    try {
      const { title, category, imageBase64, externalRef } = req.body ?? {};
      if (typeof imageBase64 !== 'string' || !imageBase64) {
        res.status(400).json({ error: 'imageBase64 is required.' });
        return;
      }
      const savedUrl = await saveBase64Image(imageBase64);
      const item: ServerPhotoItem = {
        id: `photo_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
        title: sanitizeText(title, 'Uploaded Pose Photo', 120),
        category: sanitizeCategory(category, 'custom'),
        sourceType: 'upload',
        imageUrl: savedUrl,
        externalRef: sanitizeText(externalRef, '', 120) || undefined,
        createdAt: new Date().toISOString(),
      };
      const current = await readIngestedPhotos();
      await writeIngestedPhotos([item, ...current]);
      res.status(201).json({ photo: item });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upload failed.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/photos/ingest', async (req: Request, res: Response) => {
    if (!verifyIngestAuthorization(req)) {
      res.status(401).json({ error: 'Unauthorized. Provide a valid X-API-Key header.' });
      return;
    }
    try {
      const { title, category, imageUrl, imageBase64, externalRef } = req.body ?? {};
      let resolvedLocalUrl = '';

      if (typeof imageBase64 === 'string' && imageBase64.trim()) {
        resolvedLocalUrl = await saveBase64Image(imageBase64);
      } else if (typeof imageUrl === 'string' && imageUrl.trim()) {
        resolvedLocalUrl = await fetchAndCacheExternalImage(imageUrl);
      } else {
        res.status(400).json({ error: 'Provide either imageUrl or imageBase64.' });
        return;
      }

      const item: ServerPhotoItem = {
        id: `api_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
        title: sanitizeText(title, 'API Ingested Pose', 120),
        category: sanitizeCategory(category, 'api_import'),
        sourceType: 'api_ingest',
        imageUrl: resolvedLocalUrl,
        externalRef: sanitizeText(externalRef, '', 120) || undefined,
        createdAt: new Date().toISOString(),
      };

      const current = await readIngestedPhotos();
      await writeIngestedPhotos([item, ...current]);
      res.status(201).json({ status: 'ingested', photo: item });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Photo ingest failed.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/external-database/sync', async (req: Request, res: Response) => {
    if (!verifyIngestAuthorization(req)) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    try {
      const { endpointUrl, authHeaderName, authToken } = req.body ?? {};
      if (typeof endpointUrl !== 'string' || !endpointUrl.trim()) {
        res.status(400).json({ error: 'endpointUrl is required.' });
        return;
      }

      const parsedEndpoint = await validateExternalHttpUrl(endpointUrl);
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (typeof authHeaderName === 'string' && authHeaderName.trim() && typeof authToken === 'string' && authToken.trim()) {
        const cleanHeader = authHeaderName.trim().replace(/[^a-zA-Z0-9\-_]/g, '');
        if (cleanHeader) {
          headers[cleanHeader] = authToken.trim().slice(0, 500);
        }
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      let rawJson: unknown;
      try {
        const extRes = await fetch(parsedEndpoint.toString(), {
          method: 'GET',
          headers,
          signal: controller.signal,
          redirect: 'manual',
        });
        if (!extRes.ok) {
          res.status(502).json({ error: `External API returned HTTP ${extRes.status}.` });
          return;
        }
        const text = await extRes.text();
        if (text.length > 2 * 1024 * 1024) {
          res.status(413).json({ error: 'External API JSON payload exceeds 2 MB limit.' });
          return;
        }
        rawJson = JSON.parse(text);
      } finally {
        clearTimeout(timeout);
      }

      const candidateList: unknown[] = Array.isArray(rawJson)
        ? rawJson
        : rawJson && typeof rawJson === 'object'
        ? (
            (rawJson as Record<string, unknown>).photos ||
            (rawJson as Record<string, unknown>).items ||
            (rawJson as Record<string, unknown>).data ||
            (rawJson as Record<string, unknown>).results ||
            []
          ) as unknown[]
        : [];

      if (!Array.isArray(candidateList) || candidateList.length === 0) {
        res.status(400).json({
          error: 'No photo array found. API must return an array or { photos / items / data / results: [...] }.',
        });
        return;
      }

      const imported: ServerPhotoItem[] = [];
      for (const entry of candidateList.slice(0, 8)) {
        if (!entry || typeof entry !== 'object') continue;
        const rec = entry as Record<string, unknown>;
        const rawImage =
          typeof rec.imageUrl === 'string'
            ? rec.imageUrl
            : typeof rec.url === 'string'
            ? rec.url
            : typeof rec.image === 'string'
            ? rec.image
            : '';
        if (!rawImage) continue;

        try {
          const cachedUrl = await fetchAndCacheExternalImage(rawImage);
          imported.push({
            id: `ext_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
            title: sanitizeText(rec.title ?? rec.name ?? rec.label, 'External DB Photo', 120),
            category: sanitizeCategory(rec.category, 'api_import'),
            sourceType: 'external_api',
            imageUrl: cachedUrl,
            externalRef: sanitizeText(rec.id ?? rec.externalRef, '', 120) || undefined,
            createdAt: new Date().toISOString(),
          });
        } catch {
          // Skip invalid or unreachable single items while keeping valid ones
        }
      }

      if (imported.length === 0) {
        res.status(400).json({ error: 'None of the remote records contained a valid downloadable JPEG/PNG/WebP imageUrl.' });
        return;
      }

      const current = await readIngestedPhotos();
      await writeIngestedPhotos([...imported, ...current]);
      res.status(200).json({ importedCount: imported.length, photos: imported });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'External API sync failed.';
      res.status(400).json({ error: message });
    }
  });

  app.delete('/api/photos/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_\-]+$/.test(id)) {
      res.status(400).json({ error: 'Invalid photo ID.' });
      return;
    }
    const current = await readIngestedPhotos();
    const target = current.find((p) => p.id === id);
    if (!target) {
      res.status(404).json({ error: 'Photo not found in ingested queue.' });
      return;
    }
    const next = current.filter((p) => p.id !== id);
    await writeIngestedPhotos(next);

    if (target.imageUrl.startsWith('/api/uploads/')) {
      const filename = target.imageUrl.replace('/api/uploads/', '');
      if (/^[a-zA-Z0-9_\-]+\.(jpg|jpeg|png|webp)$/.test(filename)) {
        const filePath = path.resolve(UPLOADS_DIR, filename);
        if (filePath.startsWith(UPLOADS_DIR + path.sep)) {
          await fs.unlink(filePath).catch(() => {});
        }
      }
    }
    res.json({ deleted: id });
  });

  app.post('/api/poses/analyze', (req: Request, res: Response) => {
    const { poseLabel, landmarks } = req.body ?? {};
    if (!Array.isArray(landmarks) || landmarks.length === 0 || landmarks.length > 33) {
      res.status(400).json({ error: 'landmarks must be an array of 1 to 33 keypoints.' });
      return;
    }

    const byIndex = new Map<number, { x: number; y: number; z: number; visibility: number }>();
    for (let i = 0; i < landmarks.length; i++) {
      const pt = landmarks[i];
      if (!pt || typeof pt !== 'object') continue;
      const idx = typeof pt.index === 'number' ? pt.index : i;
      if (typeof pt.x === 'number' && typeof pt.y === 'number') {
        byIndex.set(idx, {
          x: pt.x,
          y: pt.y,
          z: typeof pt.z === 'number' ? pt.z : 0,
          visibility: typeof pt.visibility === 'number' ? pt.visibility : 0.9,
        });
      }
    }

    const metrics = {
      leftElbowAngle: calcAngle(byIndex.get(11), byIndex.get(13), byIndex.get(15)),
      rightElbowAngle: calcAngle(byIndex.get(12), byIndex.get(14), byIndex.get(16)),
      leftKneeAngle: calcAngle(byIndex.get(23), byIndex.get(25), byIndex.get(27)),
      rightKneeAngle: calcAngle(byIndex.get(24), byIndex.get(26), byIndex.get(28)),
      leftHipAngle: calcAngle(byIndex.get(11), byIndex.get(23), byIndex.get(25)),
      rightHipAngle: calcAngle(byIndex.get(12), byIndex.get(24), byIndex.get(26)),
    };

    res.json({
      poseLabel: sanitizeText(poseLabel, 'Detected Pose', 120),
      landmarkCount: byIndex.size,
      normalizedFormat: 'blazepose-33',
      metrics,
      analyzedAt: new Date().toISOString(),
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KinetikPose server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
