import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Cpu,
  Download,
  Layers,
  Play,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  loadImageElement,
  renderSkeletonCanvas,
  runSkeletonInference,
  type SkeletonRenderOptions,
} from '../lib/poseEngine';
import type {
  GeneratedSkeletonResult,
  PhotoCategory,
  PhotoDatabaseItem,
} from '../types/pose';

interface SkeletonStudioProps {
  photos: PhotoDatabaseItem[];
  selectedPhoto: PhotoDatabaseItem | null;
  onSelectPhoto: (photo: PhotoDatabaseItem) => void;
  onRefreshPhotos: () => Promise<void>;
  onUploadPhoto: (file: File, title: string, category: PhotoCategory) => Promise<PhotoDatabaseItem>;
  onDeletePhoto: (photoId: string) => Promise<void>;
  skeletonResult: GeneratedSkeletonResult | null;
  onSkeletonGenerated: (result: GeneratedSkeletonResult) => void;
  onSaveToFirestore: (result: GeneratedSkeletonResult, poseLabel: string, notes: string) => Promise<void>;
  isAuthenticated: boolean;
  onRequestSignIn: () => Promise<void>;
}

const SOURCE_LABELS: Record<PhotoDatabaseItem['sourceType'], string> = {
  database_seed: 'Database',
  upload: 'Unggahan',
  api_ingest: 'Webhook API',
  external_api: 'API Eksternal',
};

const CATEGORY_LABELS: Record<PhotoCategory, string> = {
  yoga: 'Yoga',
  sprint: 'Lari',
  martial_arts: 'Bela Diri',
  dance: 'Tari',
  strength: 'Kekuatan',
  api_import: 'Impor API',
  custom: 'Kustom',
};

export const SkeletonStudio: React.FC<SkeletonStudioProps> = ({
  photos,
  selectedPhoto,
  onSelectPhoto,
  onRefreshPhotos,
  onUploadPhoto,
  onDeletePhoto,
  skeletonResult,
  onSkeletonGenerated,
  onSaveToFirestore,
  isAuthenticated,
  onRequestSignIn,
}) => {
  const [sourceFilter, setSourceFilter] = useState<'all' | PhotoDatabaseItem['sourceType']>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [poseLabelInput, setPoseLabelInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [processedIds, setProcessedIds] = useState<Record<string, boolean>>({});

  // Canvas & render options
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const [hoverCoords, setHoverCoords] = useState<{ x: string; y: string } | null>(null);
  const [renderOptions, setRenderOptions] = useState<SkeletonRenderOptions>({
    showImage: true,
    showBones: true,
    showJoints: true,
    showAngles: true,
    minVisibility: 0.3,
    selectedLandmarkIndex: null,
    bonePalette: 'cobalt',
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredPhotos = useMemo(() => {
    return photos.filter((p) => {
      if (sourceFilter !== 'all' && p.sourceType !== sourceFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          p.title.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.externalRef && p.externalRef.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [photos, sourceFilter, searchQuery]);

  // Sync canvas whenever selectedPhoto, skeletonResult, or renderOptions changes
  useEffect(() => {
    let cancelled = false;
    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas || !selectedPhoto) return;

      try {
        const img = await loadImageElement(selectedPhoto.imageUrl);
        if (cancelled) return;
        loadedImageRef.current = img;
        const activeLandmarks =
          skeletonResult && skeletonResult.photoId === selectedPhoto.id
            ? skeletonResult.landmarks
            : null;
        const activeMetrics =
          skeletonResult && skeletonResult.photoId === selectedPhoto.id
            ? skeletonResult.metrics
            : null;

        renderSkeletonCanvas(canvas, img, activeLandmarks, activeMetrics, renderOptions);
      } catch {
        if (cancelled) return;
        loadedImageRef.current = null;
        renderSkeletonCanvas(canvas, null, null, null, renderOptions);
      }
    }
    draw();
    return () => {
      cancelled = true;
    };
  }, [selectedPhoto, skeletonResult, renderOptions]);

  useEffect(() => {
    if (skeletonResult && selectedPhoto && skeletonResult.photoId === selectedPhoto.id) {
      setPoseLabelInput(skeletonResult.poseLabel);
    } else if (selectedPhoto) {
      setPoseLabelInput(selectedPhoto.title);
    }
  }, [skeletonResult, selectedPhoto]);

  const handleRunInference = useCallback(async () => {
    if (!selectedPhoto) return;
    setIsGenerating(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const result = await runSkeletonInference(selectedPhoto);
      onSkeletonGenerated(result);
      setProcessedIds((prev) => ({ ...prev, [selectedPhoto.id]: true }));
      setPoseLabelInput(result.poseLabel);
      setStatusMsg(
        `Skeleton ML berhasil diekstrak (${result.landmarkCount} keypoint dalam ${result.processingMs} ms).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menjalankan mesin ML pada foto ini.'
      );
    } finally {
      setIsGenerating(false);
    }
  }, [selectedPhoto, onSkeletonGenerated]);

  const handleBatchProcess = async () => {
    if (filteredPhotos.length === 0) return;
    setIsBatchRunning(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setBatchProgress({ done: 0, total: filteredPhotos.length });

    let successCount = 0;
    for (let i = 0; i < filteredPhotos.length; i++) {
      const photo = filteredPhotos[i];
      try {
        onSelectPhoto(photo);
        const result = await runSkeletonInference(photo);
        onSkeletonGenerated(result);
        setProcessedIds((prev) => ({ ...prev, [photo.id]: true }));
        successCount++;
        if (isAuthenticated) {
          await onSaveToFirestore(result, result.poseLabel, 'Batch ML Extraction');
        }
      } catch {
        // Continue batch even if one image fails detection
      }
      setBatchProgress({ done: i + 1, total: filteredPhotos.length });
    }

    setIsBatchRunning(false);
    setBatchProgress(null);
    setStatusMsg(
      isAuthenticated
        ? `Batch selesai: ${successCount}/${filteredPhotos.length} foto diproses & disimpan ke Firestore.`
        : `Batch selesai: ${successCount}/${filteredPhotos.length} foto diproses. Masuk Google untuk menyimpan ke Firestore.`
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 80) || 'Foto Pose';
      const uploaded = await onUploadPhoto(file, cleanName, 'custom');
      onSelectPhoto(uploaded);
      setStatusMsg(`Foto "${uploaded.title}" berhasil ditambahkan ke database backend.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async () => {
    if (!activeSkeleton) return;
    if (!isAuthenticated) {
      await onRequestSignIn();
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onSaveToFirestore(
        activeSkeleton,
        poseLabelInput.trim() || activeSkeleton.poseLabel,
        notesInput.trim()
      );
      setStatusMsg('Data skeleton (33 landmark & metrik sendi) tersimpan di Firestore.');
      setNotesInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan pose ke Firestore.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas || !selectedPhoto) return;
    const link = document.createElement('a');
    link.download = `${selectedPhoto.id}_skeleton.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleExportJson = () => {
    if (!activeSkeleton) return;
    const blob = new Blob([JSON.stringify(activeSkeleton, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${activeSkeleton.photoId}_pose_landmarks.json`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setHoverCoords({ x: nx.toFixed(3), y: ny.toFixed(3) });
  };

  const activeSkeleton =
    skeletonResult && selectedPhoto && skeletonResult.photoId === selectedPhoto.id
      ? skeletonResult
      : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Rail: Database Foto & Upload */}
      <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Database Foto ({photos.length})
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onRefreshPhotos()}
                title="Segarkan daftar foto dari backend"
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {isUploading ? 'Mengunggah...' : 'Unggah'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul atau kategori..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {/* Source Segmented Filter */}
          <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'database_seed', label: 'Studio' },
                { id: 'upload', label: 'Lokal' },
                { id: 'api_ingest', label: 'API' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sourceFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Photo List */}
        <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
          {filteredPhotos.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <Camera className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-xs font-medium text-slate-700">
                Tidak ada foto yang cocok
              </p>
              <p className="text-xs text-slate-500">
                Unggah foto baru atau tarik dataset melalui tab Integrasi API.
              </p>
            </div>
          ) : (
            filteredPhotos.map((photo) => {
              const isSelected = selectedPhoto?.id === photo.id;
              const isProcessed = processedIds[photo.id];
              return (
                <div
                  key={photo.id}
                  onClick={() => onSelectPhoto(photo)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectPhoto(photo);
                    }
                  }}
                  className={`p-3 flex items-center gap-3 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-blue-50/70'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="w-12 h-16 rounded-md bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                    {brokenImages[photo.id] ? (
                      <Camera className="w-4 h-4 text-slate-400" />
                    ) : (
                      <img
                        src={photo.imageUrl}
                        alt={photo.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [photo.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs font-semibold truncate ${
                        isSelected ? 'text-blue-700' : 'text-slate-900'
                      }`}
                    >
                      {photo.title}
                    </p>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 truncate">
                      <span>{CATEGORY_LABELS[photo.category] || photo.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{SOURCE_LABELS[photo.sourceType]}</span>
                    </div>
                    {isProcessed && (
                      <p className="mt-1 text-[11px] font-medium text-emerald-700">
                        ✓ Skeleton diekstrak
                      </p>
                    )}
                  </div>
                  {!photo.isSeed && (
                    <button
                      type="button"
                      title="Hapus foto ini"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeletePhoto(photo.id);
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Batch Trigger Footer */}
        <div className="p-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            disabled={isBatchRunning || filteredPhotos.length === 0}
            onClick={handleBatchProcess}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50"
          >
            <Cpu className="w-3.5 h-3.5 text-blue-600" />
            {isBatchRunning && batchProgress
              ? `Memproses ${batchProgress.done}/${batchProgress.total}...`
              : `Proses Semua Foto (${filteredPhotos.length})`}
          </button>
        </div>
      </aside>

      {/* Center Stage: ML Skeleton Canvas */}
      <section className="lg:col-span-6 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Canvas Control Ribbon */}
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-slate-500 mr-1" />
              {(
                [
                  { key: 'showImage', label: 'Foto' },
                  { key: 'showBones', label: 'Tulang' },
                  { key: 'showJoints', label: 'Sendi' },
                  { key: 'showAngles', label: 'Sudut' },
                ] as const
              ).map((toggle) => {
                const active = renderOptions[toggle.key];
                return (
                  <button
                    key={toggle.key}
                    type="button"
                    onClick={() =>
                      setRenderOptions((prev) => ({
                        ...prev,
                        [toggle.key]: !prev[toggle.key],
                      }))
                    }
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {toggle.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Warna Skeleton"
                value={renderOptions.bonePalette}
                onChange={(e) =>
                  setRenderOptions((prev) => ({
                    ...prev,
                    bonePalette: e.target.value as SkeletonRenderOptions['bonePalette'],
                  }))
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-md text-slate-700 focus:outline-none"
              >
                <option value="cobalt">Palet Cobalt</option>
                <option value="cyan">Palet Cyan</option>
                <option value="emerald">Palet Emerald</option>
              </select>

              <button
                type="button"
                disabled={!activeSkeleton}
                onClick={handleExportPng}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                PNG
              </button>
              <button
                type="button"
                disabled={!activeSkeleton}
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                JSON
              </button>
            </div>
          </div>

          {/* Interactive Skeleton Viewport */}
          <div className="relative bg-slate-950 flex items-center justify-center min-h-[460px] max-h-[600px] overflow-hidden">
            {selectedPhoto ? (
              <>
                <canvas
                  ref={canvasRef}
                  onMouseMove={handleCanvasMouseMove}
                  onMouseLeave={() => setHoverCoords(null)}
                  className="max-h-[580px] w-auto max-w-full object-contain cursor-crosshair"
                />
                {hoverCoords && (
                  <div className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 bg-slate-900/85 border border-slate-700 rounded text-[11px] font-mono tabular-nums text-slate-100">
                    x: {hoverCoords.x} · y: {hoverCoords.y}
                  </div>
                )}
                {activeSkeleton && (
                  <div className="pointer-events-none absolute bottom-3 left-3 px-2.5 py-1 bg-slate-900/85 border border-slate-700 rounded text-[11px] font-mono tabular-nums text-slate-100">
                    {activeSkeleton.landmarkCount} Landmark · {(activeSkeleton.confidence * 100).toFixed(1)}% Conf · {activeSkeleton.processingMs} ms
                  </div>
                )}
              </>
            ) : (
              <div className="p-8 text-center text-slate-400 text-sm">
                Pilih foto dari Database Foto di sebelah kiri untuk memulai.
              </div>
            )}
          </div>

          {/* Primary Machine Trigger & Threshold Bar */}
          <div className="p-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-[200px]">
                <label
                  htmlFor="vis-threshold"
                  className="text-xs font-medium text-slate-600 whitespace-nowrap"
                >
                  Ambang Visibilitas
                </label>
                <input
                  id="vis-threshold"
                  type="range"
                  min={0.1}
                  max={0.85}
                  step={0.05}
                  value={renderOptions.minVisibility}
                  onChange={(e) =>
                    setRenderOptions((prev) => ({
                      ...prev,
                      minVisibility: Number(e.target.value),
                    }))
                  }
                  className="w-28 accent-blue-600"
                />
                <span className="text-xs font-mono tabular-nums text-slate-700 w-10">
                  {renderOptions.minVisibility.toFixed(2)}
                </span>
              </div>

              <button
                type="button"
                disabled={!selectedPhoto || isGenerating}
                onClick={handleRunInference}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4" />
                {isGenerating ? 'Menganalisis Pose...' : 'Generate Skeleton (ML)'}
              </button>
            </div>

            {/* Firestore Save Form */}
            {activeSkeleton && (
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="pose-label-input"
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Label Pose Firestore
                    </label>
                    <input
                      id="pose-label-input"
                      type="text"
                      maxLength={120}
                      value={poseLabelInput}
                      onChange={(e) => setPoseLabelInput(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pose-notes-input"
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Catatan Biomekanika (Opsional)
                    </label>
                    <input
                      id="pose-notes-input"
                      type="text"
                      maxLength={500}
                      value={notesInput}
                      onChange={(e) => setNotesInput(e.target.value)}
                      placeholder="Mis. Postur lutut stabil 95°"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    {isAuthenticated
                      ? 'Siap disimpan ke koleksi Firestore poses.'
                      : 'Masuk dengan akun Google untuk menyimpan skeleton ke Firestore.'}
                  </p>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSave}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {isSaving
                      ? 'Menyimpan...'
                      : isAuthenticated
                      ? 'Simpan ke Firestore'
                      : 'Masuk & Simpan'}
                  </button>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
                ✖ {errorMsg}
              </div>
            )}
            {statusMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-medium">
                ✓ {statusMsg}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Right Telemetry Column: Biomechanics & 33 Keypoint Inspector */}
      <aside className="lg:col-span-3 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Telemetri Biomekanika
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sudut sendi terhitung dari koordinat BlazePose 33-titik.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500">
                Confidence Rata-rata
              </div>
              <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-900">
                {activeSkeleton
                  ? `${(activeSkeleton.confidence * 100).toFixed(1)}%`
                  : '—'}
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500">
                Waktu Inferensi ML
              </div>
              <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-900">
                {activeSkeleton ? `${activeSkeleton.processingMs} ms` : '—'}
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500">
                Lutut Kiri / Kanan
              </div>
              <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-slate-900">
                {activeSkeleton
                  ? `${activeSkeleton.metrics.leftKneeAngle ?? '—'}° / ${
                      activeSkeleton.metrics.rightKneeAngle ?? '—'
                    }°`
                  : '—'}
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500">
                Siku Kiri / Kanan
              </div>
              <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-slate-900">
                {activeSkeleton
                  ? `${activeSkeleton.metrics.leftElbowAngle ?? '—'}° / ${
                      activeSkeleton.metrics.rightElbowAngle ?? '—'
                    }°`
                  : '—'}
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500">
                Kemiringan Torso
              </div>
              <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-slate-900">
                {activeSkeleton && activeSkeleton.metrics.torsoTiltDeg !== null
                  ? `${activeSkeleton.metrics.torsoTiltDeg}°`
                  : '—'}
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500">
                Simetri Bahu
              </div>
              <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-slate-900">
                {activeSkeleton && activeSkeleton.metrics.shoulderSymmetry !== null
                  ? `${activeSkeleton.metrics.shoulderSymmetry}%`
                  : '—'}
              </div>
            </div>
          </div>
        </div>

        {/* Joint Coordinate Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Koordinat Sendi (33)
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {activeSkeleton ? `${activeSkeleton.landmarks.length} aktif` : 'Menunggu ML'}
            </span>
          </div>

          {activeSkeleton ? (
            <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100">
              {activeSkeleton.landmarks.map((lm) => {
                const isHighlighted = renderOptions.selectedLandmarkIndex === lm.index;
                return (
                  <button
                    key={lm.index}
                    type="button"
                    onClick={() =>
                      setRenderOptions((prev) => ({
                        ...prev,
                        selectedLandmarkIndex:
                          prev.selectedLandmarkIndex === lm.index ? null : lm.index,
                      }))
                    }
                    className={`w-full px-4 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                      isHighlighted ? 'bg-amber-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="font-mono text-slate-700 truncate">
                      {String(lm.index).padStart(2, '0')} · {lm.name}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                      ({lm.x.toFixed(2)}, {lm.y.toFixed(2)}) · {(lm.visibility * 100).toFixed(0)}%
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-slate-500">
              Tekan <span className="font-semibold text-slate-700">Generate Skeleton (ML)</span>{' '}
              untuk mengekstrak koordinat X, Y, Z dari foto terpilih.
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
