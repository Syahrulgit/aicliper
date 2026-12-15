import 'dotenv/config';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import express from 'express';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import type {
  ExportJobState,
  ExportedClipItem,
  FramingMode,
  SubtitleCue,
  SubtitleOptions,
  VideoAnalysisResult,
  VideoMetadata,
  YouTubeVideoInfo,
} from './src/types/clipper.ts';
import {
  ALLOWED_VIDEO_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  MAX_VIDEO_DURATION_SEC,
  buildRelativeSubtitleCues,
  formatFileSize,
  validateClipTimestamps,
  validateVideoDuration,
  validateVideoFileSelection,
} from './src/utils/clipMath.ts';
import { parseYouTubeUrl } from './src/utils/youtube.ts';
import { parseTikTokUrl } from './src/utils/tiktok.ts';
import {
  checkFfmpegCapabilities,
  probeVideoMetadata,
  renderClipWithFfmpeg,
} from './server/ffmpeg.ts';
import { analyzeVideoWithGemini, analyzeYouTubeUrlWithGemini } from './server/gemini.ts';
import { buildZipArchive } from './server/zip.ts';
import { importAuthorizedMediaUrl } from './server/sourceResolver.ts';
import { classifySourceUrl } from './server/sourceProviders.ts';

const execFileAsync = promisify(execFile);

const PORT = 3000;
const WORK_ROOT = '/tmp/ai-video-clipper';
const UPLOADS_DIR = path.join(WORK_ROOT, 'uploads');
const EXPORTS_DIR = path.join(WORK_ROOT, 'exports');

interface StoredVideo {
  metadata: VideoMetadata;
  filePath: string;
  createdAt: number;
}

interface StoredClipFile {
  clipId: string;
  videoId: string;
  filePath: string;
  downloadFilename: string;
  createdAt: number;
}

interface ChunkUploadSession {
  uploadId: string;
  filePath: string;
  originalName: string;
  mimeType: string;
  totalSize: number;
  receivedBytes: number;
  createdAt: number;
}

interface AnalysisJobState {
  status: 'idle' | 'analyzing' | 'done' | 'error';
  message: string;
  result?: VideoAnalysisResult;
  error?: string;
}

interface YouTubeJobState {
  jobId: string;
  status: 'analyzing' | 'done' | 'error';
  message: string;
  youtubeInfo: YouTubeVideoInfo;
  result?: VideoAnalysisResult;
  error?: string;
  createdAt: number;
}

const videos = new Map<string, StoredVideo>();
const jobs = new Map<string, ExportJobState>();
const clipFiles = new Map<string, StoredClipFile>();
const chunkUploads = new Map<string, ChunkUploadSession>();
const analysisStatus = new Map<string, AnalysisJobState>();
const youtubeJobs = new Map<string, YouTubeJobState>();

function resolveVideoMimeType(originalName: string, rawMimeType?: string): string {
  const lower = originalName.toLowerCase();
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (rawMimeType === 'video/quicktime' || rawMimeType === 'video/mp4') {
    return rawMimeType;
  }
  return 'video/mp4';
}

async function ensureWorkDirs(): Promise<void> {
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  await fs.mkdir(EXPORTS_DIR, { recursive: true });
}

function sanitizeFileBaseName(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'clip';
}

function streamVideoWithRange(
  req: express.Request,
  res: express.Response,
  filePath: string,
  contentType: string
): void {
  if (!fsSync.existsSync(filePath)) {
    res.status(404).json({ error: 'File video tidak ditemukan.' });
    return;
  }

  const stat = fsSync.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

    if (!Number.isFinite(start) || start >= fileSize || end >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });
    fsSync.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': fileSize,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  fsSync.createReadStream(filePath).pipe(res);
}

async function cleanupExpiredFiles(): Promise<void> {
  const maxAgeMs = 2 * 60 * 60 * 1000; // 2 hours
  const now = Date.now();

  for (const [videoId, entry] of videos.entries()) {
    if (now - entry.createdAt > maxAgeMs) {
      await fs.unlink(entry.filePath).catch(() => {});
      videos.delete(videoId);
      analysisStatus.delete(videoId);
    }
  }

  for (const [uploadId, chunkSession] of chunkUploads.entries()) {
    if (now - chunkSession.createdAt > maxAgeMs) {
      await fs.unlink(chunkSession.filePath).catch(() => {});
      chunkUploads.delete(uploadId);
    }
  }

  for (const [clipId, clip] of clipFiles.entries()) {
    if (now - clip.createdAt > maxAgeMs) {
      await fs.unlink(clip.filePath).catch(() => {});
      clipFiles.delete(clipId);
    }
  }

  for (const [jobId, job] of jobs.entries()) {
    if (now - job.createdAt > maxAgeMs) {
      jobs.delete(jobId);
    }
  }

  for (const [ytJobId, ytJob] of youtubeJobs.entries()) {
    if (now - ytJob.createdAt > maxAgeMs) {
      youtubeJobs.delete(ytJobId);
    }
  }
}

async function startServer(): Promise<void> {
  await ensureWorkDirs();
  const capabilities = await checkFfmpegCapabilities();

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.mp4';
      const safeExt = ALLOWED_VIDEO_EXTENSIONS.includes(ext as (typeof ALLOWED_VIDEO_EXTENSIONS)[number])
        ? ext
        : '.mp4';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: MAX_UPLOAD_BYTES },
  });

  app.get('/api/health', async (_req, res) => {
    const freshCaps = await checkFfmpegCapabilities();
    const youtubeDownloaderAvailable = await execFileAsync('yt-dlp', ['--version'], {
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    }).then(() => true).catch(() => false);

    res.json({
      ffmpegAvailable: freshCaps.ffmpegAvailable,
      ffprobeAvailable: freshCaps.ffprobeAvailable,
      ffmpegVersion: freshCaps.ffmpegVersion,
      youtubeDownloaderAvailable,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      maxUploadBytes: MAX_UPLOAD_BYTES,
      maxDurationSeconds: MAX_VIDEO_DURATION_SEC,
      minDurationSeconds: 5,
    });
  });

  app.post('/api/videos/upload', (req, res) => {
    upload.single('video')(req, res, async (uploadErr) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({
            error: `Ukuran file melebihi batas maksimum ${formatFileSize(MAX_UPLOAD_BYTES)}.`,
          });
          return;
        }
        res.status(400).json({ error: uploadErr.message || 'Gagal mengunggah video.' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Tidak ada file video yang dikirim.' });
        return;
      }

      const filePath = req.file.path;
      const clientValidationErr = validateVideoFileSelection({
        name: req.file.originalname,
        type: req.file.mimetype,
        size: req.file.size,
      });

      if (clientValidationErr) {
        await fs.unlink(filePath).catch(() => {});
        res.status(400).json({ error: clientValidationErr });
        return;
      }

      if (!capabilities.ffprobeAvailable) {
        await fs.unlink(filePath).catch(() => {});
        res.status(503).json({
          error: 'FFprobe tidak tersedia di runtime server sehingga metadata video tidak dapat diperiksa.',
        });
        return;
      }

      try {
        const probed = await probeVideoMetadata(filePath);
        const durationErr = validateVideoDuration(probed.duration);
        if (durationErr) {
          await fs.unlink(filePath).catch(() => {});
          res.status(400).json({ error: durationErr });
          return;
        }

        const videoId = crypto.randomUUID();
        const metadata: VideoMetadata = {
          videoId,
          originalName: req.file.originalname,
          mimeType: resolveVideoMimeType(req.file.originalname, req.file.mimetype),
          sizeBytes: req.file.size,
          duration: probed.duration,
          width: probed.width,
          height: probed.height,
          fps: probed.fps,
          hasAudio: probed.hasAudio,
          isAudioOnly: probed.isAudioOnly,
          codec: probed.codec,
          streamUrl: `/api/videos/${videoId}/stream`,
          isLandscape: !probed.isAudioOnly && probed.width > probed.height,
        };

        videos.set(videoId, {
          metadata,
          filePath,
          createdAt: Date.now(),
        });

        res.json(metadata);
      } catch (err) {
        await fs.unlink(filePath).catch(() => {});
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal membaca metadata file video.',
        });
      }
    });
  });

  app.post('/api/sources/classify', (req, res) => {
    const rawUrl = String((req.body as { url?: string })?.url || '');
    const classification = classifySourceUrl(rawUrl);
    res.json(classification);
  });

  app.post('/api/videos/import-url', async (req, res) => {
    const rawUrl = String((req.body as { url?: string })?.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Tautan sumber wajib diisi.' });
      return;
    }
    if (!capabilities.ffprobeAvailable) {
      res.status(503).json({ error: 'FFprobe tidak tersedia untuk memverifikasi file sumber.' });
      return;
    }

    const filePath = path.join(UPLOADS_DIR, `${crypto.randomUUID()}.source`);
    try {
      const imported = await importAuthorizedMediaUrl(rawUrl, filePath, MAX_UPLOAD_BYTES);
      const ext = path.extname(imported.originalName).toLowerCase();
      const normalizedName = ALLOWED_VIDEO_EXTENSIONS.includes(ext as (typeof ALLOWED_VIDEO_EXTENSIONS)[number])
        ? imported.originalName
        : `imported-media${imported.mimeType === 'audio/mpeg' ? '.mp3' : imported.mimeType === 'audio/wav' ? '.wav' : '.mp4'}`;
      const validationErr = validateVideoFileSelection({
        name: normalizedName,
        type: imported.mimeType,
        size: imported.sizeBytes,
      });
      if (validationErr) throw new Error(validationErr);

      const probed = await probeVideoMetadata(filePath);
      const durationErr = validateVideoDuration(probed.duration);
      if (durationErr) throw new Error(durationErr);

      const videoId = crypto.randomUUID();
      const metadata: VideoMetadata = {
        videoId,
        originalName: normalizedName,
        mimeType: resolveVideoMimeType(normalizedName, imported.mimeType),
        sizeBytes: imported.sizeBytes,
        duration: probed.duration,
        width: probed.width,
        height: probed.height,
        fps: probed.fps,
        hasAudio: probed.hasAudio,
        isAudioOnly: probed.isAudioOnly,
        codec: probed.codec,
        streamUrl: `/api/videos/${videoId}/stream`,
        isLandscape: !probed.isAudioOnly && probed.width > probed.height,
      };
      videos.set(videoId, { metadata, filePath, createdAt: Date.now() });
      res.json(metadata);
    } catch (err) {
      await fs.unlink(filePath).catch(() => {});
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengimpor file media dari tautan.',
      });
    }
  });

  app.post('/api/videos/upload-init', async (req, res) => {
    const body = req.body as { originalName?: string; mimeType?: string; sizeBytes?: number };
    const originalName = String(body.originalName || '').trim();
    const mimeType = String(body.mimeType || '');
    const sizeBytes = Number(body.sizeBytes || 0);

    const validationErr = validateVideoFileSelection({
      name: originalName,
      type: mimeType,
      size: sizeBytes,
    });
    if (validationErr) {
      res.status(400).json({ error: validationErr });
      return;
    }

    const uploadId = crypto.randomUUID();
    const ext = path.extname(originalName).toLowerCase() || '.mp4';
    const safeExt = ALLOWED_VIDEO_EXTENSIONS.includes(ext as (typeof ALLOWED_VIDEO_EXTENSIONS)[number])
      ? ext
      : '.mp4';
    const filePath = path.join(UPLOADS_DIR, `${uploadId}${safeExt}`);
    await fs.writeFile(filePath, Buffer.alloc(0));

    chunkUploads.set(uploadId, {
      uploadId,
      filePath,
      originalName,
      mimeType: resolveVideoMimeType(originalName, mimeType),
      totalSize: sizeBytes,
      receivedBytes: 0,
      createdAt: Date.now(),
    });

    res.json({ uploadId });
  });

  app.post(
    '/api/videos/upload-chunk/:uploadId',
    express.raw({ type: 'application/octet-stream', limit: '8mb' }),
    async (req, res) => {
      const session = chunkUploads.get(req.params.uploadId);
      if (!session) {
        res.status(404).json({ error: 'Sesi unggah tidak ditemukan.' });
        return;
      }

      const chunk = req.body as Buffer;
      if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
        res.status(400).json({ error: 'Potongan file kosong.' });
        return;
      }

      if (session.receivedBytes + chunk.length > MAX_UPLOAD_BYTES) {
        await fs.unlink(session.filePath).catch(() => {});
        chunkUploads.delete(session.uploadId);
        res.status(400).json({ error: 'Ukuran file melebihi batas maksimum.' });
        return;
      }

      await fs.appendFile(session.filePath, chunk);
      session.receivedBytes += chunk.length;
      res.json({ receivedBytes: session.receivedBytes });
    }
  );

  app.post('/api/videos/upload-complete/:uploadId', async (req, res) => {
    const session = chunkUploads.get(req.params.uploadId);
    if (!session) {
      res.status(404).json({ error: 'Sesi unggah tidak ditemukan.' });
      return;
    }
    chunkUploads.delete(session.uploadId);

    if (!capabilities.ffprobeAvailable) {
      await fs.unlink(session.filePath).catch(() => {});
      res.status(503).json({
        error: 'FFprobe tidak tersedia di runtime server sehingga metadata video tidak dapat diperiksa.',
      });
      return;
    }

    try {
      const stat = await fs.stat(session.filePath);
      const probed = await probeVideoMetadata(session.filePath);
      const durationErr = validateVideoDuration(probed.duration);
      if (durationErr) {
        await fs.unlink(session.filePath).catch(() => {});
        res.status(400).json({ error: durationErr });
        return;
      }

      const videoId = crypto.randomUUID();
      const metadata: VideoMetadata = {
        videoId,
        originalName: session.originalName,
        mimeType: session.mimeType,
        sizeBytes: stat.size,
        duration: probed.duration,
        width: probed.width,
        height: probed.height,
        fps: probed.fps,
        hasAudio: probed.hasAudio,
        isAudioOnly: probed.isAudioOnly,
        codec: probed.codec,
        streamUrl: `/api/videos/${videoId}/stream`,
        isLandscape: !probed.isAudioOnly && probed.width > probed.height,
      };

      videos.set(videoId, {
        metadata,
        filePath: session.filePath,
        createdAt: Date.now(),
      });

      res.json(metadata);
    } catch (err) {
      await fs.unlink(session.filePath).catch(() => {});
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal membaca metadata file video.',
      });
    }
  });

  app.get('/api/videos/:videoId/stream', (req, res) => {
    const entry = videos.get(req.params.videoId);
    if (!entry) {
      res.status(404).json({ error: 'Video tidak ditemukan atau telah dihapus.' });
      return;
    }
    streamVideoWithRange(req, res, entry.filePath, entry.metadata.mimeType || 'video/mp4');
  });

  app.get('/api/videos/:videoId/analysis-status', (req, res) => {
    const status = analysisStatus.get(req.params.videoId);
    res.json(status || { status: 'idle', message: '' });
  });

  app.post('/api/videos/:videoId/analyze', async (req, res) => {
    const entry = videos.get(req.params.videoId);
    if (!entry) {
      res.status(404).json({ error: 'Video sumber tidak ditemukan. Silakan unggah ulang video.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum tersedia di konfigurasi server. Periksa panel Secrets.',
      });
      return;
    }

    const existing = analysisStatus.get(req.params.videoId);
    if (existing?.status === 'analyzing') {
      res.status(202).json(existing);
      return;
    }

    const initialState: AnalysisJobState = {
      status: 'analyzing',
      message: 'Mengirim video ke AI untuk analisis audio & visual...',
    };
    analysisStatus.set(req.params.videoId, initialState);

    void (async () => {
      try {
        const result = await analyzeVideoWithGemini({
          filePath: entry.filePath,
          mimeType: entry.metadata.mimeType,
          duration: entry.metadata.duration,
          isLandscape: entry.metadata.isLandscape,
          onStatus: (message) => {
            analysisStatus.set(req.params.videoId, { status: 'analyzing', message });
          },
        });

        analysisStatus.set(req.params.videoId, {
          status: 'done',
          message: 'Analisis selesai',
          result,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Analisis AI gagal dijalankan.';
        analysisStatus.set(req.params.videoId, {
          status: 'error',
          message,
          error: message,
        });
      }
    })();

    res.status(202).json(initialState);
  });

  app.post('/api/tiktok/preview', async (req, res) => {
    const rawUrl = String((req.body as { url?: string })?.url || '');
    const parsed = parseTikTokUrl(rawUrl);
    if (!parsed.valid) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    try {
      const oembedUrl = new URL('https://www.tiktok.com/oembed');
      oembedUrl.searchParams.set('url', parsed.canonicalUrl);
      const response = await fetch(oembedUrl, {
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        res.status(400).json({
          error: 'Pratinjau TikTok tidak tersedia. Pastikan video bersifat publik dan tautannya benar.',
        });
        return;
      }
      const meta = (await response.json()) as {
        title?: string;
        author_name?: string;
        author_url?: string;
        thumbnail_url?: string;
        html?: string;
      };
      res.json({
        platform: 'TikTok',
        canonicalUrl: parsed.canonicalUrl,
        title: meta.title || 'Video TikTok',
        authorName: meta.author_name || 'Kreator TikTok',
        authorUrl: meta.author_url || '',
        thumbnailUrl: meta.thumbnail_url || '',
        embedHtml: meta.html || '',
        processingAvailable: false,
        message: 'Tautan TikTok berhasil dikenali. API publik hanya menyediakan metadata/pratinjau, bukan file video untuk dianalisis atau dipotong.',
      });
    } catch {
      res.status(400).json({
        error: 'Gagal mengambil pratinjau TikTok. Gunakan tautan video publik lengkap (tiktok.com/@akun/video/ID).',
      });
    }
  });

  app.post('/api/youtube/analyze', async (req, res) => {
    const rawUrl = String((req.body as { url?: string })?.url || '');
    const parsed = parseYouTubeUrl(rawUrl);
    if (!parsed.valid) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum tersedia di konfigurasi server. Periksa panel Secrets.',
      });
      return;
    }

    let youtubeInfo: YouTubeVideoInfo = {
      videoId: parsed.videoId,
      canonicalUrl: parsed.canonicalUrl,
      embedUrl: parsed.embedUrl,
      title: `Video YouTube (${parsed.videoId})`,
      authorName: 'YouTube',
      thumbnailUrl: `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`,
    };

    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (oembedRes.ok) {
        const meta = (await oembedRes.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        youtubeInfo = {
          ...youtubeInfo,
          title: meta.title || youtubeInfo.title,
          authorName: meta.author_name || youtubeInfo.authorName,
          thumbnailUrl: meta.thumbnail_url || youtubeInfo.thumbnailUrl,
        };
      } else if (oembedRes.status === 401 || oembedRes.status === 403 || oembedRes.status === 404) {
        res.status(400).json({
          error: 'Video YouTube tidak ditemukan atau bersifat privat/tidak diizinkan untuk disematkan.',
        });
        return;
      }
    } catch {
      // Proceed with fallback metadata if oEmbed times out
    }

    const jobId = crypto.randomUUID();
    const initialState: YouTubeJobState = {
      jobId,
      status: 'analyzing',
      message: 'Mengirim tautan YouTube ke layanan AI untuk analisis audio & visual...',
      youtubeInfo,
      createdAt: Date.now(),
    };
    youtubeJobs.set(jobId, initialState);

    void (async () => {
      try {
        const result = await analyzeYouTubeUrlWithGemini({
          canonicalUrl: parsed.canonicalUrl,
          videoTitle: youtubeInfo.title,
          onStatus: (message) => {
            const current = youtubeJobs.get(jobId);
            if (current) {
              youtubeJobs.set(jobId, { ...current, status: 'analyzing', message });
            }
          },
        });

        const current = youtubeJobs.get(jobId);
        if (current) {
          youtubeJobs.set(jobId, {
            ...current,
            status: 'done',
            message: 'Analisis selesai',
            youtubeInfo: {
              ...current.youtubeInfo,
              estimatedDuration: result.estimatedDurationSeconds,
            },
            result,
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Analisis tautan YouTube gagal dijalankan.';
        const current = youtubeJobs.get(jobId);
        if (current) {
          youtubeJobs.set(jobId, {
            ...current,
            status: 'error',
            message,
            error: message,
          });
        }
      }
    })();

    res.status(202).json(initialState);
  });

  app.get('/api/youtube/jobs/:jobId', (req, res) => {
    const job = youtubeJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Sesi analisis YouTube tidak ditemukan.' });
      return;
    }
    res.json(job);
  });

  app.post('/api/videos/:videoId/export', async (req, res) => {
    const entry = videos.get(req.params.videoId);
    if (!entry) {
      res.status(404).json({ error: 'Video sumber tidak ditemukan.' });
      return;
    }

    const freshCaps = await checkFfmpegCapabilities();
    if (!freshCaps.ffmpegAvailable) {
      res.status(503).json({
        error: 'FFmpeg tidak dapat dijalankan pada runtime ini, sehingga pemotongan dan ekspor MP4 tidak tersedia.',
      });
      return;
    }

    const body = req.body as {
      clips?: Array<{
        id: string;
        title: string;
        startTime: number;
        endTime: number;
        score?: number;
        caption?: string;
        hashtags?: string[];
        transcript: string;
        subjectCenterX?: number;
        subtitles?: SubtitleCue[];
      }>;
      framingMode?: FramingMode;
      subtitleOptions?: SubtitleOptions;
    };

    const requestedClips = Array.isArray(body.clips) ? body.clips : [];
    if (requestedClips.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu kandidat klip untuk dipotong.' });
      return;
    }

    for (const c of requestedClips) {
      const check = validateClipTimestamps(Number(c.startTime), Number(c.endTime), entry.metadata.duration);
      if (!check.valid) {
        res.status(400).json({ error: `Klip "${c.title}": ${check.error}` });
        return;
      }
    }

    const framingMode: FramingMode = body.framingMode === 'fit_blur' ? 'fit_blur' : 'crop_9_16';
    const subtitleOptions: SubtitleOptions = {
      position:
        body.subtitleOptions?.position === 'top' || body.subtitleOptions?.position === 'middle'
          ? body.subtitleOptions.position
          : 'bottom',
      size:
        body.subtitleOptions?.size === 'small' || body.subtitleOptions?.size === 'large'
          ? body.subtitleOptions.size
          : 'medium',
    };

    const jobId = crypto.randomUUID();
    const jobWorkDir = path.join(EXPORTS_DIR, jobId);
    await fs.mkdir(jobWorkDir, { recursive: true });

    const items: ExportedClipItem[] = requestedClips.map((c) => ({
      clipId: crypto.randomUUID(),
      candidateId: c.id,
      title: c.title,
      startTime: Number(c.startTime),
      endTime: Number(c.endTime),
      duration: Number((Number(c.endTime) - Number(c.startTime)).toFixed(1)),
      score: Number.isFinite(Number(c.score)) ? Number(c.score) : undefined,
      caption: typeof c.caption === 'string' ? c.caption : undefined,
      hashtags: Array.isArray(c.hashtags) ? c.hashtags : undefined,
      width: 1080,
      height: 1920,
      fileSizeBytes: 0,
      framingMode,
      status: 'queued',
      progress: 0,
      stageLabel: 'Dalam antrean',
    }));

    const jobState: ExportJobState = {
      jobId,
      videoId: req.params.videoId,
      status: 'processing',
      overallProgress: 0,
      items,
      createdAt: Date.now(),
    };
    jobs.set(jobId, jobState);

    // Run export sequentially in background so FFmpeg doesn't thrash CPU
    void (async () => {
      for (let idx = 0; idx < requestedClips.length; idx += 1) {
        const reqClip = requestedClips[idx];
        const item = jobState.items[idx];
        item.status = 'processing';
        item.progress = 2;
        item.stageLabel = 'Memulai proses FFmpeg';

        const outputPath = path.join(jobWorkDir, `${item.clipId}.mp4`);
        const cues = buildRelativeSubtitleCues(
          reqClip.subtitles || [],
          item.startTime,
          item.endTime,
          reqClip.transcript || ''
        );

        try {
          const result = await renderClipWithFfmpeg({
            inputPath: entry.filePath,
            outputPath,
            workDir: jobWorkDir,
            clipId: item.clipId,
            startTime: item.startTime,
            endTime: item.endTime,
            srcWidth: entry.metadata.width,
            srcHeight: entry.metadata.height,
            hasAudio: entry.metadata.hasAudio,
            isAudioOnly: entry.metadata.isAudioOnly,
            framingMode,
            subjectCenterX: Number(reqClip.subjectCenterX ?? 0.5),
            cues,
            subtitleOptions,
            onProgress: (pct, stageLabel) => {
              item.progress = pct;
              item.stageLabel = stageLabel;
              const sum = jobState.items.reduce((acc, it) => acc + it.progress, 0);
              jobState.overallProgress = Math.round(sum / jobState.items.length);
            },
          });

          item.status = 'completed';
          item.progress = 100;
          item.stageLabel = 'Siap diunduh';
          item.width = result.width;
          item.height = result.height;
          item.fileSizeBytes = result.fileSizeBytes;
          item.duration = result.duration;
          item.streamUrl = `/api/clips/${item.clipId}/stream`;
          item.downloadUrl = `/api/clips/${item.clipId}/download`;

          clipFiles.set(item.clipId, {
            clipId: item.clipId,
            videoId: req.params.videoId,
            filePath: outputPath,
            downloadFilename: `${sanitizeFileBaseName(item.title)}-9x16.mp4`,
            createdAt: Date.now(),
          });
        } catch (err) {
          item.status = 'failed';
          item.progress = 0;
          item.stageLabel = 'Gagal memproses';
          item.error = err instanceof Error ? err.message : 'Gagal memotong klip video.';
        }

        const totalProgress = jobState.items.reduce(
          (acc, it) => acc + (it.status === 'completed' || it.status === 'failed' ? 100 : it.progress),
          0
        );
        jobState.overallProgress = Math.round(totalProgress / jobState.items.length);
      }

      const anySucceeded = jobState.items.some((it) => it.status === 'completed');
      jobState.status = anySucceeded ? 'completed' : 'failed';
      jobState.overallProgress = 100;
    })();

    res.status(202).json(jobState);
  });

  app.get('/api/jobs/:jobId', (req, res) => {
    const job = jobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Job pemrosesan tidak ditemukan.' });
      return;
    }
    res.json(job);
  });

  app.get('/api/clips/:clipId/stream', (req, res) => {
    const clip = clipFiles.get(req.params.clipId);
    if (!clip) {
      res.status(404).json({ error: 'Klip hasil ekspor tidak ditemukan.' });
      return;
    }
    streamVideoWithRange(req, res, clip.filePath, 'video/mp4');
  });

  app.get('/api/clips/:clipId/download', (req, res) => {
    const clip = clipFiles.get(req.params.clipId);
    if (!clip || !fsSync.existsSync(clip.filePath)) {
      res.status(404).json({ error: 'File MP4 tidak ditemukan atau belum selesai diproses.' });
      return;
    }
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${clip.downloadFilename}"`);
    res.sendFile(clip.filePath);
  });

  app.get('/api/jobs/:jobId/download-all', async (req, res) => {
    const job = jobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Job pemrosesan tidak ditemukan.' });
      return;
    }

    const completedItems = job.items.filter((it) => it.status === 'completed');
    if (completedItems.length === 0) {
      res.status(400).json({ error: 'Belum ada klip MP4 yang selesai dibuat untuk diunduh.' });
      return;
    }

    const entries: Array<{ filename: string; data: Buffer }> = [];
    const metadataLines: string[] = ['AI PODCAST CLIPPER — CAPTION & HASHTAG KLIP', ''];

    for (let i = 0; i < completedItems.length; i += 1) {
      const item = completedItems[i];
      const stored = clipFiles.get(item.clipId);
      if (!stored || !fsSync.existsSync(stored.filePath)) continue;
      const data = await fs.readFile(stored.filePath);
      const indexedName = `${String(i + 1).padStart(2, '0')}-${stored.downloadFilename}`;
      entries.push({ filename: indexedName, data });

      metadataLines.push(`${i + 1}. ${item.title} (${indexedName})`);
      if (item.score !== undefined) metadataLines.push(`   Skor AI: ${item.score}/100`);
      if (item.caption) metadataLines.push(`   Caption: ${item.caption}`);
      if (item.hashtags?.length) metadataLines.push(`   Hashtag: ${item.hashtags.join(' ')}`);
      metadataLines.push('');
    }

    if (entries.length === 0) {
      res.status(404).json({ error: 'File klip sudah kedaluwarsa atau telah dihapus.' });
      return;
    }

    entries.push({
      filename: 'caption-dan-hashtag.txt',
      data: Buffer.from(metadataLines.join('\n'), 'utf8'),
    });

    const zipBuffer = buildZipArchive(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.setHeader('Content-Disposition', 'attachment; filename="ai-podcast-clips.zip"');
    res.send(zipBuffer);
  });

  app.delete('/api/videos/:videoId', async (req, res) => {
    const { videoId } = req.params;
    const entry = videos.get(videoId);
    if (entry) {
      await fs.unlink(entry.filePath).catch(() => {});
      videos.delete(videoId);
    }
    analysisStatus.delete(videoId);

    for (const [clipId, clip] of clipFiles.entries()) {
      if (clip.videoId === videoId) {
        await fs.unlink(clip.filePath).catch(() => {});
        clipFiles.delete(clipId);
      }
    }

    res.json({ deleted: true });
  });

  // Periodic temp cleanup every 15 minutes
  setInterval(() => {
    void cleanupExpiredFiles();
  }, 15 * 60 * 1000).unref();

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR disabled */'
        );
        res.setHeader('Content-Type', 'application/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Video Clipper server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
