import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Link2,
  Play,
  Send,
  Trash2,
} from 'lucide-react';
import {
  deleteApiConnectorFromFirestore,
  listApiConnectorsFromFirestore,
  saveApiConnectorToFirestore,
} from '../lib/firebase';
import type {
  ApiConnectorRecord,
  GeneratedSkeletonResult,
  PhotoCategory,
  PhotoDatabaseItem,
} from '../types/pose';

interface ApiIntegrationConsoleProps {
  userId: string | null;
  authReady: boolean;
  onPhotosAdded: (photos: PhotoDatabaseItem[], selectFirst?: boolean) => void;
  latestSkeleton: GeneratedSkeletonResult | null;
}

export const ApiIntegrationConsole: React.FC<ApiIntegrationConsoleProps> = ({
  userId,
  authReady,
  onPhotosAdded,
  latestSkeleton,
}) => {
  const [originUrl, setOriginUrl] = useState('');
  const [copiedCurl, setCopiedCurl] = useState(false);

  // Webhook Ingest Tester State
  const [ingestTitle, setIngestTitle] = useState('Pose Kiriman API');
  const [ingestCategory, setIngestCategory] = useState<PhotoCategory>('api_import');
  const [ingestImageUrl, setIngestImageUrl] = useState('');
  const [ingestExternalRef, setIngestExternalRef] = useState('ext-db-101');
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestResult, setIngestResult] = useState<string | null>(null);
  const [ingestError, setIngestError] = useState<string | null>(null);

  // External Database Pull State
  const [connectorName, setConnectorName] = useState('Server Foto Utama');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [authToken, setAuthToken] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [connectors, setConnectors] = useState<ApiConnectorRecord[]>([]);

  // Pose Biomechanics API Test
  const [analyzeOutput, setAnalyzeOutput] = useState<string | null>(null);
  const [isAnalyzingApi, setIsAnalyzingApi] = useState(false);

  useEffect(() => {
    setOriginUrl(window.location.origin);
  }, []);

  useEffect(() => {
    if (!authReady || !userId) {
      setConnectors([]);
      return;
    }
    listApiConnectorsFromFirestore(userId)
      .then(setConnectors)
      .catch(() => {});
  }, [authReady, userId]);

  const curlSnippet = `curl -X POST "${originUrl || 'https://your-app-url'}/api/photos/ingest" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_INGEST_API_KEY" \\
  -d '{
    "title": "Atlet Lari Database #42",
    "category": "sprint",
    "externalRef": "db-42",
    "imageUrl": "https://example.com/photos/runner-42.jpg"
  }'`;

  const handleCopyCurl = () => {
    navigator.clipboard.writeText(curlSnippet);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 1800);
  };

  const handleTestIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsIngesting(true);
    setIngestError(null);
    setIngestResult(null);

    try {
      const res = await fetch('/api/photos/ingest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-KinetikPose-Client': 'web',
        },
        body: JSON.stringify({
          title: ingestTitle,
          category: ingestCategory,
          imageUrl: ingestImageUrl,
          externalRef: ingestExternalRef,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mengirim foto ke endpoint ingest.');
      }
      onPhotosAdded([data.photo], true);
      setIngestResult(
        `Berhasil masuk ke Database Foto (${data.photo.id}). Berpindah ke Mesin Skeleton...`
      );
      setIngestImageUrl('');
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : 'Gagal ingest foto.');
    } finally {
      setIsIngesting(false);
    }
  };

  const handleExternalSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSyncing(true);
    setSyncError(null);
    setSyncResult(null);
    try {
      const res = await fetch('/api/external-database/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-KinetikPose-Client': 'web',
        },
        body: JSON.stringify({
          endpointUrl,
          authHeaderName: authHeaderName.trim() || undefined,
          authToken: authToken.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal sinkronisasi API eksternal.');
      }

      if (userId && endpointUrl.trim()) {
        await saveApiConnectorToFirestore(
          userId,
          connectorName,
          endpointUrl,
          authHeaderName
        ).catch(() => {});
        const updated = await listApiConnectorsFromFirestore(userId).catch(() => []);
        setConnectors(updated);
      }

      onPhotosAdded(data.photos, true);
      setSyncResult(
        `${data.importedCount} foto berhasil ditarik dari API Anda dan dimuat ke Mesin Skeleton.`
      );
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Sinkronisasi API eksternal gagal.'
      );
    } finally {
      setIsSyncing(false);
    }
  };

  const handleTestAnalyzeApi = async () => {
    if (!latestSkeleton) return;
    setIsAnalyzingApi(true);
    try {
      const res = await fetch('/api/poses/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          poseLabel: latestSkeleton.poseLabel,
          landmarks: latestSkeleton.landmarks,
        }),
      });
      const data = await res.json();
      setAnalyzeOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setAnalyzeOutput(
        err instanceof Error ? err.message : 'Gagal memanggil /api/poses/analyze'
      );
    } finally {
      setIsAnalyzingApi(false);
    }
  };

  const handleRemoveConnector = async (id: string) => {
    await deleteApiConnectorFromFirestore(id);
    if (userId) {
      const next = await listApiConnectorsFromFirestore(userId);
      setConnectors(next);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Panel 1: Kirim Foto ke Backend Webhook (/api/photos/ingest) */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              1. Endpoint Kirim Foto ke Backend
            </h2>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Kirim foto langsung dari server atau aplikasi Anda melalui REST API di
              bawah ini. Backend akan mengunduh dan menyimpannya dengan aman agar siap
              diproses oleh mesin ML skeleton.
            </p>
          </div>

          <div className="bg-slate-950 text-slate-100 rounded-lg p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-cyan-400">
                POST /api/photos/ingest
              </span>
              <button
                type="button"
                onClick={handleCopyCurl}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors"
              >
                {copiedCurl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copiedCurl ? 'Disalin' : 'Salin cURL'}
              </button>
            </div>
            <pre className="text-[11px] font-mono overflow-x-auto leading-relaxed text-slate-300">
              {curlSnippet}
            </pre>
          </div>

          <form onSubmit={handleTestIngest} className="space-y-3 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-semibold text-slate-900">
              Uji Kirim Payload Langsung
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Judul Foto
                </label>
                <input
                  type="text"
                  required
                  value={ingestTitle}
                  onChange={(e) => setIngestTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Kategori
                </label>
                <select
                  value={ingestCategory}
                  onChange={(e) => setIngestCategory(e.target.value as PhotoCategory)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                >
                  <option value="api_import">Impor API</option>
                  <option value="yoga">Yoga</option>
                  <option value="sprint">Lari</option>
                  <option value="martial_arts">Bela Diri</option>
                  <option value="dance">Tari</option>
                  <option value="strength">Kekuatan</option>
                  <option value="custom">Kustom</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  URL Foto Publik (HTTPS JPEG/PNG/WebP)
                </label>
                <input
                  type="url"
                  required
                  value={ingestImageUrl}
                  onChange={(e) => setIngestImageUrl(e.target.value)}
                  placeholder="https://domain-anda.com/foto-pose.jpg"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  External ID
                </label>
                <input
                  type="text"
                  value={ingestExternalRef}
                  onChange={(e) => setIngestExternalRef(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-mono"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={isIngesting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {isIngesting ? 'Mengirim...' : 'Kirim Foto ke Backend'}
            </button>

            {ingestError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
                ✖ {ingestError}
              </div>
            )}
            {ingestResult && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                ✓ {ingestResult}
              </div>
            )}
          </form>
        </section>

        {/* Panel 2: Tarik Dataset Foto dari API Eksternal */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              2. Tarik Foto dari API Database Anda
            </h2>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Masukkan URL endpoint API JSON Anda yang mengembalikan daftar foto
              (<code className="font-mono text-[11px] text-slate-800">[{`{ title, imageUrl, category }`}]</code>
              ). Token autentikasi hanya dikirim saat sinkronisasi dan tidak disimpan ke
              Firestore.
            </p>
          </div>

          <form onSubmit={handleExternalSync} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nama Koneksi
                </label>
                <input
                  type="text"
                  required
                  value={connectorName}
                  onChange={(e) => setConnectorName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  URL Endpoint API Foto
                </label>
                <input
                  type="url"
                  required
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  placeholder="https://api.domain-anda.com/v1/photos"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nama Header Auth (Opsional)
                </label>
                <input
                  type="text"
                  value={authHeaderName}
                  onChange={(e) => setAuthHeaderName(e.target.value)}
                  placeholder="Authorization atau X-API-Key"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nilai Token / API Key (Opsional)
                </label>
                <input
                  type="password"
                  value={authToken}
                  onChange={(e) => setAuthToken(e.target.value)}
                  placeholder="Bearer ... (tidak disimpan di DB)"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSyncing}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <Link2 className="w-3.5 h-3.5" />
              {isSyncing ? 'Menarik Foto...' : 'Sinkronkan Database Foto'}
            </button>

            {syncError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
                ✖ {syncError}
              </div>
            )}
            {syncResult && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                ✓ {syncResult}
              </div>
            )}
          </form>

          {/* Saved Firestore Connectors */}
          {userId && connectors.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <h3 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-blue-600" />
                Endpoint Tersimpan di Firestore
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {connectors.map((conn) => (
                  <div
                    key={conn.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setConnectorName(conn.name);
                        setEndpointUrl(conn.endpointUrl);
                        setAuthHeaderName(conn.authHeaderName || 'Authorization');
                      }}
                      className="text-left min-w-0 flex-1 hover:text-blue-600"
                    >
                      <div className="font-medium text-slate-900 truncate">{conn.name}</div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {conn.endpointUrl}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveConnector(conn.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                      title="Hapus koneksi"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Panel 3: Backend Pose Normalization API */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              3. API Normalisasi & Biomekanika Backend (<span className="font-mono text-blue-600">POST /api/poses/analyze</span>)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Kirim array 33 landmark ke backend untuk menghitung sudut fleksi sendi dan
              standarisasi format BlazePose-33.
            </p>
          </div>
          <button
            type="button"
            disabled={!latestSkeleton || isAnalyzingApi}
            onClick={handleTestAnalyzeApi}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 text-blue-600" />
            {latestSkeleton
              ? isAnalyzingApi
                ? 'Memanggil API...'
                : 'Uji dengan Skeleton Aktif'
              : 'Generate 1 Skeleton Dulu'}
          </button>
        </div>

        {analyzeOutput && (
          <pre className="bg-slate-950 text-slate-200 text-xs font-mono p-4 rounded-lg overflow-x-auto max-h-64">
            {analyzeOutput}
          </pre>
        )}
      </section>
    </div>
  );
};
