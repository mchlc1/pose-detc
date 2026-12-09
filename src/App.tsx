import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ApiIntegrationConsole } from './components/ApiIntegrationConsole';
import { FirestoreRepository } from './components/FirestoreRepository';
import { SkeletonStudio } from './components/SkeletonStudio';
import {
  auth,
  ensureUserProfile,
  registerPhotoSourceInFirestore,
  savePoseToFirestore,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import type {
  GeneratedSkeletonResult,
  PhotoCategory,
  PhotoDatabaseItem,
} from './types/pose';

type WorkspaceTab = 'studio' | 'repository' | 'api';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file gambar.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [photos, setPhotos] = useState<PhotoDatabaseItem[]>([]);
  const [selectedPhoto, setSelectedPhoto] = useState<PhotoDatabaseItem | null>(null);
  const [skeletonResult, setSkeletonResult] = useState<GeneratedSkeletonResult | null>(null);
  const [loadingPhotos, setLoadingPhotos] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        ensureUserProfile(currentUser).catch(() => {});
      }
    });
    return unsubscribe;
  }, []);

  const fetchPhotos = useCallback(async () => {
    setLoadingPhotos(true);
    try {
      const res = await fetch('/api/photos');
      if (!res.ok) throw new Error('Gagal memuat daftar foto dari backend.');
      const data = await res.json();
      const list: PhotoDatabaseItem[] = Array.isArray(data.photos) ? data.photos : [];
      setPhotos(list);
      setSelectedPhoto((prev) => {
        if (prev && list.some((item) => item.id === prev.id)) return prev;
        return list[0] || null;
      });
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingPhotos(false);
    }
  }, []);

  useEffect(() => {
    fetchPhotos();
  }, [fetchPhotos]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Gagal masuk dengan Google.'
      );
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await signOutUser();
  };

  const handleUploadPhoto = async (
    file: File,
    title: string,
    category: PhotoCategory
  ): Promise<PhotoDatabaseItem> => {
    const imageBase64 = await fileToBase64(file);
    const res = await fetch('/api/photos/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, category, imageBase64 }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Gagal mengunggah foto.');
    }
    const created: PhotoDatabaseItem = data.photo;
    setPhotos((prev) => [created, ...prev]);

    if (user) {
      await registerPhotoSourceInFirestore(user.uid, created, 'pending').catch(() => {});
    }
    return created;
  };

  const handleDeletePhoto = async (photoId: string) => {
    const res = await fetch(`/api/photos/${encodeURIComponent(photoId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return;
    setPhotos((prev) => {
      const next = prev.filter((p) => p.id !== photoId);
      if (selectedPhoto?.id === photoId) {
        setSelectedPhoto(next[0] || null);
      }
      return next;
    });
  };

  const handlePhotosAddedFromApi = (
    added: PhotoDatabaseItem[],
    selectFirst = true
  ) => {
    setPhotos((prev) => {
      const existingIds = new Set(prev.map((p) => p.id));
      const fresh = added.filter((p) => !existingIds.has(p.id));
      return [...fresh, ...prev];
    });
    if (selectFirst && added.length > 0) {
      setSelectedPhoto(added[0]);
      setActiveTab('studio');
    }
  };

  const handleSaveToFirestore = async (
    result: GeneratedSkeletonResult,
    poseLabel: string,
    notes: string
  ) => {
    if (!user) {
      await handleSignIn();
      return;
    }
    const matchedPhoto = photos.find((p) => p.id === result.photoId);
    if (matchedPhoto) {
      await registerPhotoSourceInFirestore(user.uid, matchedPhoto, 'processed').catch(
        () => {}
      );
    }
    await savePoseToFirestore(
      user.uid,
      {
        ...result,
        poseLabel: poseLabel.trim() || result.poseLabel,
      },
      notes
    );
  };

  const firstName = user?.displayName?.split(' ')[0] || 'Akun';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('studio');
            }}
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            KinetikPose
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="flex items-center gap-6 overflow-x-auto">
            {(
              [
                { id: 'studio', label: 'Mesin Skeleton' },
                { id: 'repository', label: 'Repositori Firestore' },
                { id: 'api', label: 'Integrasi API' },
              ] as const
            ).map((nav) => {
              const isActive = activeTab === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => setActiveTab(nav.id)}
                  className={`py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-blue-600 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {nav.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Keluar ({firstName})
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Masuk Google
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 space-y-6">
        {/* Compact Workspace Summary Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-display font-bold tracking-tight text-slate-900 text-balance">
              {activeTab === 'studio' &&
                'Ekstraksi Skeleton Machine Learning dari Database Foto'}
              {activeTab === 'repository' &&
                'Penyimpanan Pose & Koordinat Sendi Firestore'}
              {activeTab === 'api' &&
                'Integrasi Backend API & Sinkronisasi Database Foto'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {activeTab === 'studio' &&
                'Pilih foto dari database atau unggahan API, deteksi 33 titik kerangka tubuh dengan BlazePose ML, lalu simpan hasilnya ke Firestore.'}
              {activeTab === 'repository' &&
                'Inspeksi ulang kerangka tubuh, ubah label pose, ekspor JSON biomekanika, atau arsipkan catatan tersimpan.'}
              {activeTab === 'api' &&
                'Kirim foto lewat webhook REST API atau hubungkan endpoint database foto eksternal Anda langsung ke mesin skeleton.'}
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 font-mono tabular-nums">
            <span>{photos.length} Foto Siap</span>
            <span aria-hidden="true">·</span>
            <span>BlazePose 33-Keypoint</span>
            <span aria-hidden="true">·</span>
            <span>{user ? 'Firestore Terhubung' : 'Mode Pratinjau'}</span>
          </div>
        </div>

        {authError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
            ✖ {authError}
          </div>
        )}

        {activeTab === 'studio' && (
          loadingPhotos && photos.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Memuat database foto dari backend...
            </div>
          ) : (
            <SkeletonStudio
              photos={photos}
              selectedPhoto={selectedPhoto}
              onSelectPhoto={(photo) => setSelectedPhoto(photo)}
              onRefreshPhotos={fetchPhotos}
              onUploadPhoto={handleUploadPhoto}
              onDeletePhoto={handleDeletePhoto}
              skeletonResult={skeletonResult}
              onSkeletonGenerated={(res) => setSkeletonResult(res)}
              onSaveToFirestore={handleSaveToFirestore}
              isAuthenticated={Boolean(user)}
              onRequestSignIn={handleSignIn}
            />
          )
        )}

        {activeTab === 'repository' && (
          <FirestoreRepository
            userId={user?.uid || null}
            authReady={authReady}
            onRequestSignIn={handleSignIn}
            onGoToStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'api' && (
          <ApiIntegrationConsole
            userId={user?.uid || null}
            authReady={authReady}
            onPhotosAdded={handlePhotosAddedFromApi}
            latestSkeleton={skeletonResult}
          />
        )}
      </main>
    </div>
  );
}
