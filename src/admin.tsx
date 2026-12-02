import React, { Component, ErrorInfo, ReactNode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  Timestamp,
} from 'firebase/firestore';
import './index.css';
import {
  ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';

interface BadgeRecord {
  id: string;
  attendeeName: string;
  photoDataUrl: string;
  hasPhoto: boolean;
  consentGiven: boolean;
  sourceAction: string;
  createdAt?: Timestamp | null;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AdminErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Admin Gallery ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#0B1120] text-slate-100">
          <div className="max-w-md w-full rounded-2xl bg-slate-900/90 border border-red-500/30 p-6 text-center space-y-4">
            <h1 className="text-lg font-bold text-white">Something went wrong</h1>
            <p className="text-xs text-slate-400 break-words">
              {this.state.message || 'Unable to load organizer badge gallery.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-sm cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const TEMPLATE_W = 3752;
const TEMPLATE_H = 4290;
const PHOTO_BOX = { x: 1182, y: 1567, w: 1403, h: 1382 };
const NAME_BOX = { x: 1188, y: 3025, w: 1398, h: 221 };
const EXPORT_W = 1500;
const EXPORT_H = 1715;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function triggerDownload(url: string, filename: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function safeSlug(name: string): string {
  return (
    name
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Kwara_Builder'
  );
}

async function downloadFullFlyer(record: BadgeRecord) {
  const [tplImg, photoImg] = await Promise.all([
    loadImage('/assets/aistudio/WA_1795277052735_80ac71a6.png'),
    record.hasPhoto && record.photoDataUrl ? loadImage(record.photoDataUrl) : Promise.resolve(null),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = EXPORT_W;
  canvas.height = EXPORT_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const scaleX = EXPORT_W / TEMPLATE_W;
  const scaleY = EXPORT_H / TEMPLATE_H;

  if (tplImg) {
    ctx.drawImage(tplImg, 0, 0, EXPORT_W, EXPORT_H);
  } else {
    ctx.fillStyle = '#11161F';
    ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);
  }

  if (photoImg) {
    const sqX = Math.round(PHOTO_BOX.x * scaleX);
    const sqY = Math.round(PHOTO_BOX.y * scaleY);
    const sqW = Math.round(PHOTO_BOX.w * scaleX);
    const sqH = Math.round(PHOTO_BOX.h * scaleY);
    ctx.save();
    ctx.beginPath();
    ctx.rect(sqX, sqY, sqW, sqH);
    ctx.clip();
    ctx.drawImage(photoImg, sqX, sqY, sqW, sqH);
    ctx.restore();
  }

  const barX = NAME_BOX.x * scaleX;
  const barY = NAME_BOX.y * scaleY;
  const barW = NAME_BOX.w * scaleX;
  const barH = NAME_BOX.h * scaleY;
  const centerX = barX + barW / 2;
  const centerY = barY + barH / 2;
  const maxTextW = barW - 36;
  const name = record.attendeeName || 'Kwara Builder';

  let fontSize = 54;
  ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
  while (ctx.measureText(name).width > maxTextW && fontSize > 30) {
    fontSize -= 2;
    ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
  }

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;

  if (ctx.measureText(name).width > maxTextW && name.includes(' ')) {
    const words = name.split(/\s+/);
    const mid = Math.ceil(words.length / 2);
    const line1 = words.slice(0, mid).join(' ');
    const line2 = words.slice(mid).join(' ');
    let wrapSize = 32;
    ctx.font = `800 ${wrapSize}px "Plus Jakarta Sans", sans-serif`;
    while (
      (ctx.measureText(line1).width > maxTextW || ctx.measureText(line2).width > maxTextW) &&
      wrapSize > 20
    ) {
      wrapSize -= 2;
      ctx.font = `800 ${wrapSize}px "Plus Jakarta Sans", sans-serif`;
    }
    const lineGap = wrapSize * 1.12;
    ctx.fillText(line1, centerX, centerY - lineGap / 2 + 1);
    ctx.fillText(line2, centerX, centerY + lineGap / 2 + 1);
  } else {
    ctx.fillText(name, centerX, centerY + 2);
  }
  ctx.restore();

  triggerDownload(canvas.toDataURL('image/png'), `Flyer-${safeSlug(name)}.png`);
}

function downloadPortraitPhoto(record: BadgeRecord) {
  if (!record.photoDataUrl) return;
  const ext = record.photoDataUrl.startsWith('data:image/webp')
    ? 'webp'
    : record.photoDataUrl.startsWith('data:image/png')
      ? 'png'
      : 'jpg';
  triggerDownload(record.photoDataUrl, `Portrait-${safeSlug(record.attendeeName)}.${ext}`);
}

function formatDate(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  return ts.toDate().toLocaleString('en-NG', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sourceLabel(action: string): string {
  switch (action) {
    case 'photo_upload':
      return 'Photo Upload';
    case 'name_update':
      return 'Name Edit';
    case 'share_whatsapp':
      return 'WhatsApp';
    case 'share_native':
      return 'Share Sheet';
    case 'share_x':
      return 'Post on X';
    default:
      return 'Download';
  }
}

function AdminGalleryApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [badges, setBadges] = useState<BadgeRecord[]>([]);
  const [loadingBadges, setLoadingBadges] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [photoFilter, setPhotoFilter] = useState<'all' | 'photo' | 'name-only'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renderingFlyerId, setRenderingFlyerId] = useState<string | null>(null);
  const [batchDownloading, setBatchDownloading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const isAuthorizedAdmin = Boolean(
    user &&
      user.email &&
      user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase() &&
      user.emailVerified
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !isAuthorizedAdmin) {
      setBadges([]);
      setLoadingBadges(false);
      setQueryError(null);
      return;
    }

    setLoadingBadges(true);
    setQueryError(null);
    const unsub = onSnapshot(
      collection(db, 'badges'),
      (snapshot) => {
        const items: BadgeRecord[] = snapshot.docs.map((d) => {
          const data = d.data() as Partial<BadgeRecord>;
          return {
            id: d.id,
            attendeeName: data.attendeeName || 'Kwara Builder',
            photoDataUrl: data.photoDataUrl || '',
            hasPhoto: Boolean(data.hasPhoto && data.photoDataUrl),
            consentGiven: Boolean(data.consentGiven),
            sourceAction: data.sourceAction || 'download',
            createdAt: data.createdAt || null,
          };
        });
        items.sort((a, b) => {
          const aMs = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
          const bMs = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
          return bMs - aMs;
        });
        setBadges(items);
        setLoadingBadges(false);
      },
      (error) => {
        setLoadingBadges(false);
        setQueryError(
          error instanceof Error ? error.message : 'Failed to load badges from Firestore.'
        );
        try {
          handleFirestoreError(error, OperationType.LIST, 'badges');
        } catch {
          // Structured context already logged; UI banner surfaces message
        }
      }
    );

    return () => unsub();
  }, [authReady, isAuthorizedAdmin]);

  const filteredBadges = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return badges.filter((item) => {
      if (photoFilter === 'photo' && !item.hasPhoto) return false;
      if (photoFilter === 'name-only' && item.hasPhoto) return false;
      if (q && !item.attendeeName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [badges, searchQuery, photoFilter]);

  const photoCount = useMemo(
    () => badges.filter((b) => b.hasPhoto).length,
    [badges]
  );

  async function handleSignIn() {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.'
      );
    }
  }

  async function handleSignOut() {
    setAuthError(null);
    await signOut(auth);
  }

  async function handleDeleteBadge(badgeId: string) {
    const path = `badges/${badgeId}`;
    try {
      await deleteDoc(doc(db, 'badges', badgeId));
      setConfirmDeleteId(null);
      setStatusMessage('Badge entry removed.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  function handleExportCsv() {
    const rows = [
      ['ID', 'Attendee Name', 'Has Photo', 'Source Action', 'Submitted At'],
      ...filteredBadges.map((b) => [
        b.id,
        b.attendeeName.replace(/"/g, '""'),
        b.hasPhoto ? 'Yes' : 'No',
        sourceLabel(b.sourceAction),
        formatDate(b.createdAt),
      ]),
    ];
    const csv = rows
      .map((cols) => cols.map((val) => `"${val}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `kwara-reinvent-badges-${new Date().toISOString().slice(0, 10)}.csv`);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setStatusMessage(`Exported ${filteredBadges.length} badge record(s) to CSV.`);
  }

  async function handleDownloadAllPhotos() {
    const withPhotos = filteredBadges.filter((b) => b.hasPhoto && b.photoDataUrl);
    if (!withPhotos.length) {
      setStatusMessage('No photos in the current filter to download.');
      return;
    }
    setBatchDownloading(true);
    setStatusMessage(`Downloading ${withPhotos.length} portrait photo(s)...`);
    for (let i = 0; i < withPhotos.length; i += 1) {
      downloadPortraitPhoto(withPhotos[i]);
      await new Promise((r) => setTimeout(r, 220));
    }
    setBatchDownloading(false);
    setStatusMessage(`Downloaded ${withPhotos.length} portrait photo(s).`);
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#0B1120] text-slate-100">
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#0B1120]/90 border-b border-white/10">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <a
              href="/"
              className="font-bold text-xs min-[380px]:text-sm sm:text-base text-white whitespace-nowrap truncate hover:text-emerald-300 transition-colors"
            >
              SBG UNILORIN <span className="text-[#FF9900]">×</span> KWASU
            </a>
            <span className="hidden sm:inline-block text-xs text-slate-500">/</span>
            <span className="hidden sm:inline-block text-xs font-mono text-emerald-400 whitespace-nowrap">
              Organizer Badge Gallery
            </span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <a
              href="/badge"
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] sm:text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
            >
              Badge Studio
            </a>
            {user && (
              <button
                type="button"
                onClick={handleSignOut}
                className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-[11px] sm:text-xs font-medium text-red-300 transition-colors cursor-pointer whitespace-nowrap"
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8">
        {!authReady ? (
          <div className="max-w-md mx-auto mt-16 p-8 rounded-2xl bg-slate-900/70 border border-white/10 text-center">
            <p className="text-sm text-slate-400">Checking organizer session...</p>
          </div>
        ) : !user ? (
          <div className="max-w-md mx-auto mt-12 p-7 rounded-2xl bg-slate-900/80 border border-white/10 shadow-2xl text-center space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 mx-auto flex items-center justify-center">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-white">Organizer Access Only</h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
                Sign in with your authorized organizer Google account ({ADMIN_EMAIL}) to view and download attendee names and badge portraits.
              </p>
            </div>
            {authError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 text-left">
                {authError}
              </div>
            )}
            <button
              type="button"
              onClick={handleSignIn}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-gradient-to-r from-[#00E676] to-[#10B981] hover:brightness-105 text-slate-950 font-extrabold text-sm transition-all cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        ) : !isAuthorizedAdmin ? (
          <div className="max-w-md mx-auto mt-12 p-7 rounded-2xl bg-slate-900/80 border border-amber-500/30 text-center space-y-4">
            <h1 className="text-lg font-extrabold text-white">Unauthorized Account</h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Signed in as <span className="text-white font-mono">{user.email}</span>. Only{' '}
              <span className="text-emerald-300 font-mono">{ADMIN_EMAIL}</span> has organizer access.
            </p>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
            >
              Switch Google Account
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <p className="text-xs font-mono text-emerald-400 uppercase tracking-wider mb-1">
                  Live Attendee Submissions
                </p>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                  Kwara Builders Badge Gallery
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={!filteredBadges.length}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-white/10 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                >
                  Export Names (CSV)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadAllPhotos}
                  disabled={batchDownloading || photoCount === 0}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#00E676] to-[#10B981] hover:brightness-105 disabled:opacity-40 text-slate-950 font-extrabold text-xs transition-all cursor-pointer"
                >
                  {batchDownloading ? 'Downloading...' : 'Download All Photos'}
                </button>
              </div>
            </div>

            {queryError && (
              <div className="px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200">
                Firestore read error: {queryError}
              </div>
            )}

            {statusMessage && (
              <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-3">
                <span>{statusMessage}</span>
                <button
                  type="button"
                  onClick={() => setStatusMessage(null)}
                  className="text-emerald-300 hover:text-white cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Stats + Search Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-xl bg-slate-900/70 border border-white/10">
                <span className="text-xs text-slate-400 block">Total Captured Badges</span>
                <span className="text-2xl font-extrabold font-mono text-white mt-1 block">
                  {badges.length}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-white/10">
                <span className="text-xs text-slate-400 block">With Cropped Portrait</span>
                <span className="text-2xl font-extrabold font-mono text-emerald-400 mt-1 block">
                  {photoCount}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-slate-900/70 border border-white/10">
                <span className="text-xs text-slate-400 block">Name Only</span>
                <span className="text-2xl font-extrabold font-mono text-amber-400 mt-1 block">
                  {badges.length - photoCount}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-slate-900/60 p-3.5 rounded-xl border border-white/10">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search attendee name..."
                className="flex-1 bg-slate-950/90 border border-white/15 focus:border-emerald-400 rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {(
                  [
                    ['all', 'All'],
                    ['photo', 'With Photo'],
                    ['name-only', 'Name Only'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPhotoFilter(key)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      photoFilter === key
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-white/5 text-slate-400 hover:text-white border border-white/10'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {loadingBadges ? (
              <div className="py-16 text-center text-sm text-slate-400">
                Loading submitted badges...
              </div>
            ) : filteredBadges.length === 0 ? (
              <div className="py-16 text-center rounded-2xl bg-slate-900/40 border border-white/10 px-4">
                <p className="text-sm font-semibold text-white">No submitted badges yet</p>
                <p className="text-xs text-slate-400 mt-1">
                  When attendees upload a photo, edit their name, or download/share their flyer on /badge, it will appear here live.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredBadges.map((item) => (
                  <article
                    key={item.id}
                    className="rounded-2xl bg-slate-900/75 border border-white/10 overflow-hidden flex flex-col"
                  >
                    <div className="aspect-[1403/1382] bg-slate-950 relative overflow-hidden flex items-center justify-center">
                      {item.hasPhoto && item.photoDataUrl ? (
                        <img
                          src={item.photoDataUrl}
                          alt={item.attendeeName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-center p-4">
                          <div className="w-14 h-14 rounded-full bg-white/5 border border-white/10 mx-auto flex items-center justify-center text-lg font-extrabold text-slate-400 mb-2">
                            {item.attendeeName.slice(0, 2).toUpperCase()}
                          </div>
                          <span className="text-xs text-slate-500">Name-only badge</span>
                        </div>
                      )}
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-slate-950/80 border border-white/15 text-[10px] font-mono text-slate-300">
                        {sourceLabel(item.sourceAction)}
                      </span>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <h2 className="font-bold text-base text-white truncate">
                          {item.attendeeName}
                        </h2>
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {formatDate(item.createdAt)}
                        </p>
                      </div>

                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={!item.hasPhoto}
                            onClick={() => downloadPortraitPhoto(item)}
                            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-35 border border-white/10 text-xs font-semibold text-slate-200 cursor-pointer"
                          >
                            Save Photo
                          </button>
                          <button
                            type="button"
                            disabled={renderingFlyerId === item.id}
                            onClick={async () => {
                              setRenderingFlyerId(item.id);
                              await downloadFullFlyer(item);
                              setRenderingFlyerId(null);
                            }}
                            className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300 cursor-pointer"
                          >
                            {renderingFlyerId === item.id ? 'Rendering...' : 'Save Flyer'}
                          </button>
                        </div>

                        {confirmDeleteId === item.id ? (
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] text-red-300">Remove entry?</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded bg-white/5 text-[11px] text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteBadge(item.id)}
                                className="px-2 py-1 rounded bg-red-500/80 text-[11px] font-bold text-white cursor-pointer"
                              >
                                Confirm
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="w-full py-1 text-[11px] text-slate-500 hover:text-red-400 transition-colors cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

const rootEl = document.getElementById('admin-root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <AdminErrorBoundary>
        <AdminGalleryApp />
      </AdminErrorBoundary>
    </React.StrictMode>
  );
}
