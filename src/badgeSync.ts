import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ALLOWED_SOURCE_ACTIONS,
  BadgeSourceAction,
  db,
  handleFirestoreError,
  MAX_NAME_LENGTH,
  MAX_PHOTO_DATA_URL_LENGTH,
  OperationType,
} from './firebase';

interface BadgeSubmissionInput {
  attendeeName: string;
  croppedCanvas: HTMLCanvasElement | null;
  sourceAction: BadgeSourceAction;
  consentGiven: boolean;
}

declare global {
  interface Window {
    __submitBadgeToFirebase?: (payload: BadgeSubmissionInput) => Promise<void>;
  }
}

const submittedSignatures = new Set<string>();

function createSafeBadgeId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `badge_${Date.now().toString(36)}_${rand}`;
}

function compressPortraitCanvas(sourceCanvas: HTMLCanvasElement): string {
  const targetW = 640;
  const targetH = Math.round(targetW * (sourceCanvas.height / sourceCanvas.width));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = targetW;
  workCanvas.height = targetH;
  const ctx = workCanvas.getContext('2d');
  if (!ctx) return '';

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);

  // Try crisp WebP first, then JPEG fallback, keeping cleanly under Firestore 350KB cap
  const mimes = ['image/webp', 'image/jpeg'] as const;
  const qualities = [0.84, 0.72, 0.58, 0.45];

  for (const mime of mimes) {
    for (const q of qualities) {
      const candidate = workCanvas.toDataURL(mime, q);
      if (
        (candidate.startsWith('data:image/webp;base64,') ||
          candidate.startsWith('data:image/jpeg;base64,')) &&
        candidate.length <= MAX_PHOTO_DATA_URL_LENGTH
      ) {
        return candidate;
      }
    }
  }

  // Final smaller fallback for extremely high-entropy images
  const tinyCanvas = document.createElement('canvas');
  tinyCanvas.width = 440;
  tinyCanvas.height = Math.round(440 * (sourceCanvas.height / sourceCanvas.width));
  const tinyCtx = tinyCanvas.getContext('2d');
  if (!tinyCtx) return '';
  tinyCtx.drawImage(sourceCanvas, 0, 0, tinyCanvas.width, tinyCanvas.height);
  const jpegSmall = tinyCanvas.toDataURL('image/jpeg', 0.65);
  return jpegSmall.length <= MAX_PHOTO_DATA_URL_LENGTH ? jpegSmall : '';
}

interface PendingBadgeQueueWindow extends Window {
  __pendingBadgeSync?: BadgeSubmissionInput[];
}

window.__submitBadgeToFirebase = async function submitBadgeToFirebase({
  attendeeName,
  croppedCanvas,
  sourceAction,
  consentGiven,
}: BadgeSubmissionInput): Promise<void> {
  if (!consentGiven) return;

  const cleanName = String(attendeeName || '').trim().slice(0, MAX_NAME_LENGTH);
  if (!cleanName) return;

  const hasCustomPhoto = Boolean(croppedCanvas && croppedCanvas.width > 0 && croppedCanvas.height > 0);
  // Skip untouched placeholder badges when attendee neither uploaded a photo nor typed a real name
  if (!hasCustomPhoto && (cleanName === 'Kwara Builder' || cleanName === 'Your Name')) return;

  const safeAction: BadgeSourceAction = ALLOWED_SOURCE_ACTIONS.includes(sourceAction)
    ? sourceAction
    : 'download';

  const photoDataUrl = hasCustomPhoto && croppedCanvas ? compressPortraitCanvas(croppedCanvas) : '';
  const hasPhoto = Boolean(photoDataUrl);

  const signature = `${cleanName}|${hasPhoto ? photoDataUrl.length + ':' + photoDataUrl.slice(-24) : 'no-photo'}`;
  if (submittedSignatures.has(signature)) return;
  submittedSignatures.add(signature);

  const badgeId = createSafeBadgeId();
  const path = `badges/${badgeId}`;

  try {
    await setDoc(doc(db, 'badges', badgeId), {
      id: badgeId,
      attendeeName: cleanName,
      photoDataUrl,
      hasPhoto,
      consentGiven: true,
      sourceAction: safeAction,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    submittedSignatures.delete(signature);
    try {
      handleFirestoreError(error, OperationType.CREATE, path);
    } catch (loggedErr) {
      // Never disrupt attendee badge download/share UX
      console.warn('Badge sync skipped:', loggedErr);
    }
  }
};

const queued = (window as PendingBadgeQueueWindow).__pendingBadgeSync;
if (Array.isArray(queued) && queued.length > 0) {
  const items = queued.splice(0, queued.length);
  for (const item of items) {
    void window.__submitBadgeToFirebase(item);
  }
}
