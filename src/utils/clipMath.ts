import type { SubtitleCue } from '../types/clipper.ts';

export const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.mp3', '.m4a', '.wav'] as const;
export const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/x-m4v',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'application/octet-stream',
] as const;

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
export const MIN_VIDEO_DURATION_SEC = 5;
export const MAX_VIDEO_DURATION_SEC = 3600; // 60 minutes
export const MIN_CLIP_DURATION_SEC = 5;
export const MAX_CLIP_DURATION_SEC = 120;

export function formatTimestamp(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '00:00';
  }
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatPreciseTimestamp(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '00:00.0';
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}

export function parseTimestampInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  const parts = trimmed.split(':').map((p) => p.trim());
  if (parts.length < 2 || parts.length > 3) return null;
  if (parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;

  const nums = parts.map(Number);
  if (parts.length === 2) {
    const [m, s] = nums;
    if (s >= 60) return null;
    return m * 60 + s;
  }
  const [h, m, s] = nums;
  if (m >= 60 || s >= 60) return null;
  return h * 3600 + m * 60 + s;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx === 0 ? 0 : idx === 1 ? 0 : 1;
  return `${value.toFixed(decimals)} ${units[idx]}`;
}

export function validateVideoFileSelection(file: {
  name: string;
  type: string;
  size: number;
}): string | null {
  const lowerName = file.name.toLowerCase();
  const hasValidExt = ALLOWED_VIDEO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasValidMime =
    file.type === '' ||
    ALLOWED_VIDEO_MIME_TYPES.includes(file.type as (typeof ALLOWED_VIDEO_MIME_TYPES)[number]);

  if (!hasValidExt || !hasValidMime) {
    return 'Format tidak didukung. Gunakan file video MP4/MOV atau audio podcast MP3/M4A/WAV.';
  }
  if (file.size <= 0) {
    return 'File video kosong atau tidak dapat dibaca.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return `Ukuran file melebihi batas maksimum ${formatFileSize(MAX_UPLOAD_BYTES)}.`;
  }
  return null;
}

export function validateVideoDuration(durationSeconds: number): string | null {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return 'Durasi video tidak valid atau file video rusak.';
  }
  if (durationSeconds < MIN_VIDEO_DURATION_SEC) {
    return `Durasi video terlalu pendek (${durationSeconds.toFixed(1)} detik). Minimum durasi adalah ${MIN_VIDEO_DURATION_SEC} detik.`;
  }
  if (durationSeconds > MAX_VIDEO_DURATION_SEC) {
    return `Durasi video melebihi batas maksimum ${Math.round(MAX_VIDEO_DURATION_SEC / 60)} menit.`;
  }
  return null;
}

export function validateClipTimestamps(
  startTime: number,
  endTime: number,
  videoDuration: number
): { valid: boolean; error?: string; duration: number } {
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime)) {
    return { valid: false, error: 'Timestamp mulai dan selesai harus berupa angka yang valid.', duration: 0 };
  }
  if (startTime < 0) {
    return { valid: false, error: 'Timestamp mulai tidak boleh kurang dari 00:00.', duration: 0 };
  }
  if (endTime > videoDuration + 0.25) {
    return {
      valid: false,
      error: `Timestamp selesai melebihi durasi video (${formatTimestamp(videoDuration)}).`,
      duration: 0,
    };
  }
  const duration = Math.max(0, endTime - startTime);
  if (endTime <= startTime) {
    return { valid: false, error: 'Timestamp selesai harus lebih besar dari timestamp mulai.', duration: 0 };
  }
  if (duration < MIN_CLIP_DURATION_SEC) {
    return {
      valid: false,
      error: `Durasi klip minimal ${MIN_CLIP_DURATION_SEC} detik (saat ini ${duration.toFixed(1)} detik).`,
      duration,
    };
  }
  if (duration > MAX_CLIP_DURATION_SEC) {
    return {
      valid: false,
      error: `Durasi klip maksimal ${MAX_CLIP_DURATION_SEC} detik (saat ini ${duration.toFixed(1)} detik).`,
      duration,
    };
  }
  return { valid: true, duration };
}

export function computeVerticalCropGeometry(
  srcWidth: number,
  srcHeight: number,
  focusCenterX = 0.5
): {
  cropW: number;
  cropH: number;
  cropX: number;
  cropY: number;
  needsHorizontalTrim: boolean;
  targetWidth: number;
  targetHeight: number;
} {
  const safeW = Math.max(16, Math.round(srcWidth));
  const safeH = Math.max(16, Math.round(srcHeight));
  const targetRatio = 9 / 16;
  const srcRatio = safeW / safeH;

  // Ensure even dimensions for yuv420p H.264 encoding
  const makeEven = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

  let cropW = safeW;
  let cropH = safeH;
  let cropX = 0;
  let cropY = 0;

  if (srcRatio > targetRatio + 0.01) {
    // Wider than 9:16 (e.g. 16:9 or 1:1) -> crop horizontally around focusCenterX
    cropH = makeEven(safeH);
    cropW = makeEven(Math.min(safeW, Math.round(cropH * targetRatio)));
    const clampedFocus = Math.min(1, Math.max(0, focusCenterX));
    const desiredCenter = clampedFocus * safeW;
    const rawX = Math.round(desiredCenter - cropW / 2);
    cropX = Math.max(0, Math.min(safeW - cropW, rawX));
    cropY = 0;
  } else if (srcRatio < targetRatio - 0.01) {
    // Taller than 9:16 -> crop vertically centered slightly above middle to protect faces
    cropW = makeEven(safeW);
    cropH = makeEven(Math.min(safeH, Math.round(cropW / targetRatio)));
    cropX = 0;
    cropY = Math.max(0, Math.min(safeH - cropH, Math.round((safeH - cropH) * 0.35)));
  } else {
    cropW = makeEven(safeW);
    cropH = makeEven(safeH);
  }

  return {
    cropW,
    cropH,
    cropX,
    cropY,
    needsHorizontalTrim: srcRatio > targetRatio + 0.15,
    targetWidth: 1080,
    targetHeight: 1920,
  };
}

export function buildRelativeSubtitleCues(
  rawCues: SubtitleCue[],
  clipStart: number,
  clipEnd: number,
  fallbackTranscript: string
): SubtitleCue[] {
  const clipDuration = Math.max(0.5, clipEnd - clipStart);

  const normalized = (rawCues || [])
    .filter((c) => c && typeof c.text === 'string' && c.text.trim().length > 0)
    .map((c) => {
      const start = Math.max(0, c.startTime - clipStart);
      const end = Math.min(clipDuration, c.endTime - clipStart);
      return {
        startTime: Number(start.toFixed(2)),
        endTime: Number(end.toFixed(2)),
        text: c.text.trim(),
      };
    })
    .filter((c) => c.endTime - c.startTime >= 0.25)
    .sort((a, b) => a.startTime - b.startTime);

  if (normalized.length > 0) {
    return normalized;
  }

  // Fallback: split transcript into clean chunks across clipDuration
  const cleanText = (fallbackTranscript || '').trim();
  if (!cleanText) {
    return [];
  }

  const words = cleanText.split(/\s+/).filter(Boolean);
  const wordsPerCue = 6;
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += wordsPerCue) {
    chunks.push(words.slice(i, i + wordsPerCue).join(' '));
  }
  if (chunks.length === 0) return [];

  const sliceDuration = clipDuration / chunks.length;
  return chunks.map((text, index) => ({
    startTime: Number((index * sliceDuration).toFixed(2)),
    endTime: Number(Math.min(clipDuration, (index + 1) * sliceDuration).toFixed(2)),
    text,
  }));
}
