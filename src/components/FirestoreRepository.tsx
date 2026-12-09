import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Database,
  Download,
  Eye,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  archivePoseInFirestore,
  deletePoseFromFirestore,
  listUserPosesFromFirestore,
  updatePoseMetadataInFirestore,
} from '../lib/firebase';
import { loadImageElement, renderSkeletonCanvas } from '../lib/poseEngine';
import type { StoredPoseRecord } from '../types/pose';

interface FirestoreRepositoryProps {
  userId: string | null;
  authReady: boolean;
  onRequestSignIn: () => Promise<void>;
  onGoToStudio: () => void;
}

export const FirestoreRepository: React.FC<FirestoreRepositoryProps> = ({
  userId,
  authReady,
  onRequestSignIn,
  onGoToStudio,
}) => {
  const [poses, setPoses] = useState<StoredPoseRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedPose, setSelectedPose] = useState<StoredPoseRecord | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'verified' | 'archived'>('all');
  const [editLabel, setEditLabel] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [showPhotoLayer, setShowPhotoLayer] = useState(true);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadPoses = async () => {
    if (!userId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await listUserPosesFromFirestore(userId);
      setPoses(list);
      if (list.length > 0 && !selectedPose) {
        setSelectedPose(list[0]);
      } else if (selectedPose) {
        const refreshed = list.find((item) => item.id === selectedPose.id) || list[0] || null;
        setSelectedPose(refreshed);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat pose dari Firestore.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authReady && userId) {
      loadPoses();
    } else if (authReady && !userId) {
      setPoses([]);
      setSelectedPose(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, userId]);

  useEffect(() => {
    if (selectedPose) {
      setEditLabel(selectedPose.poseLabel);
      setEditNotes(selectedPose.notes || '');
    }
  }, [selectedPose]);

  useEffect(() => {
    let cancelled = false;
    async function renderPreview() {
      const canvas = previewCanvasRef.current;
      if (!canvas || !selectedPose) return;
      let img: HTMLImageElement | null = null;
      try {
        img = await loadImageElement(selectedPose.imageUrl);
      } catch {
        img = null;
      }
      if (cancelled) return;
      renderSkeletonCanvas(
        canvas,
        img,
        selectedPose.landmarks,
        selectedPose.metrics,
        {
          showImage: showPhotoLayer && Boolean(img),
          showBones: true,
          showJoints: true,
          showAngles: true,
          minVisibility: 0.25,
          selectedLandmarkIndex: null,
          bonePalette: 'cyan',
        }
      );
    }
    renderPreview();
    return () => {
      cancelled = true;
    };
  }, [selectedPose, showPhotoLayer]);

  const handleSaveEdit = async () => {
    if (!selectedPose || selectedPose.status === 'archived') return;
    setIsUpdating(true);
    setErrorMsg(null);
    try {
      await updatePoseMetadataInFirestore(selectedPose.id, editLabel, editNotes);
      await loadPoses();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui pose.');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleArchive = async (poseId: string) => {
    setErrorMsg(null);
    try {
      await archivePoseInFirestore(poseId);
      await loadPoses();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengarsipkan pose.');
    }
  };

  const handleDelete = async (poseId: string) => {
    setErrorMsg(null);
    try {
      await deletePoseFromFirestore(poseId);
      if (selectedPose?.id === poseId) setSelectedPose(null);
      await loadPoses();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus pose.');
    }
  };

  const handleExportPoseJson = (pose: StoredPoseRecord) => {
    const blob = new Blob([JSON.stringify(pose, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `firestore_pose_${pose.id}.json`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  const visiblePoses = poses.filter((p) =>
    statusFilter === 'all' ? true : p.status === statusFilter
  );

  if (!authReady) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Memeriksa sesi autentikasi Firebase...
      </div>
    );
  }

  if (!userId) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 max-w-xl mx-auto text-center space-y-4">
        <Database className="w-8 h-8 text-blue-600 mx-auto" />
        <h2 className="text-lg font-semibold text-slate-900">
          Repositori Pose Firestore
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Masuk dengan akun Google untuk melihat, mengedit, dan mengekspor pose
          skeleton hasil Machine Learning yang tersimpan di koleksi Firestore Anda.
        </p>
        <button
          type="button"
          onClick={onRequestSignIn}
          className="px-5 py-2.5 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          Masuk dengan Google
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Koleksi Firestore: <span className="font-mono text-blue-600">poses</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Menampilkan {visiblePoses.length} dokumen skeleton tersimpan untuk akun Anda.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'verified', label: 'Terverifikasi' },
                { id: 'archived', label: 'Diarsipkan' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadPoses}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
          ✖ {errorMsg}
        </div>
      )}

      {loading && poses.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl h-80 animate-pulse" />
        </div>
      ) : visiblePoses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <Database className="w-7 h-7 text-slate-400 mx-auto" />
          <h3 className="text-sm font-semibold text-slate-900">
            Belum Ada Skeleton di Firestore
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Pilih foto di Mesin Skeleton, jalankan ekstraksi Machine Learning, lalu klik
            Simpan ke Firestore untuk mencatat koordinat skeleton di sini.
          </p>
          <button
            type="button"
            onClick={onGoToStudio}
            className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
          >
            Buka Mesin Skeleton
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Table List */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">Label Pose</th>
                    <th className="py-3 px-3 text-right">Titik</th>
                    <th className="py-3 px-3 text-right">Conf</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {visiblePoses.map((pose) => {
                    const isSelected = selectedPose?.id === pose.id;
                    return (
                      <tr
                        key={pose.id}
                        onClick={() => setSelectedPose(pose)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 truncate max-w-[230px]">
                            {pose.poseLabel}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[230px]">
                            {pose.photoTitle} · {pose.processingMs} ms
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {pose.landmarkCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {(pose.confidence * 100).toFixed(1)}%
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`text-xs font-medium ${
                              pose.status === 'verified'
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {pose.status === 'verified' ? '● Aktif' : '■ Arsip'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div
                            className="inline-flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              title="Inspeksi skeleton"
                              onClick={() => setSelectedPose(pose)}
                              className="p-1.5 text-slate-500 hover:text-blue-600 rounded"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Unduh JSON"
                              onClick={() => handleExportPoseJson(pose)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            {pose.status !== 'archived' && (
                              <button
                                type="button"
                                title="Arsipkan (kunci perubahan)"
                                onClick={() => handleArchive(pose.id)}
                                className="p-1.5 text-slate-500 hover:text-amber-600 rounded"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Hapus dari Firestore"
                              onClick={() => handleDelete(pose.id)}
                              className="p-1.5 text-slate-500 hover:text-rose-600 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Inspector Side Panel */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            {selectedPose ? (
              <div>
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-500 truncate">
                    ID: {selectedPose.id}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPhotoLayer((v) => !v)}
                    className="px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-700 rounded-md hover:bg-slate-200 transition-colors"
                  >
                    {showPhotoLayer ? 'Mode Blueprint' : 'Tampilkan Foto'}
                  </button>
                </div>

                <div className="bg-slate-950 flex items-center justify-center h-[320px] overflow-hidden">
                  <canvas
                    ref={previewCanvasRef}
                    className="max-h-[300px] w-auto max-w-full object-contain"
                  />
                </div>

                <div className="p-4 space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Label Pose
                    </label>
                    <input
                      type="text"
                      disabled={selectedPose.status === 'archived'}
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Catatan
                    </label>
                    <textarea
                      rows={2}
                      disabled={selectedPose.status === 'archived'}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 disabled:opacity-60"
                    />
                  </div>
                  {selectedPose.status !== 'archived' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={handleSaveEdit}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        {isUpdating ? 'Menyimpan...' : 'Perbarui Metadata'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-slate-500">
                Pilih satu baris di tabel untuk mempratinjau skeleton.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
