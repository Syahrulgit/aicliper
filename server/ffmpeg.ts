import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FramingMode, SubtitleCue, SubtitleOptions } from '../src/types/clipper.ts';
import { computeVerticalCropGeometry } from '../src/utils/clipMath.ts';
import { generateAssContent } from './subtitles.ts';

const execFileAsync = promisify(execFile);

export interface FfmpegCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  ffmpegVersion: string;
}

export interface ProbedVideoInfo {
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  isAudioOnly: boolean;
  codec: string;
}

export async function checkFfmpegCapabilities(): Promise<FfmpegCapabilities> {
  let ffmpegAvailable = false;
  let ffprobeAvailable = false;
  let ffmpegVersion = '';

  try {
    const { stdout } = await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    ffmpegAvailable = true;
    const firstLine = stdout.split('\n')[0] || '';
    ffmpegVersion = firstLine.replace(/^ffmpeg version\s+/i, '').split(' ')[0] || 'available';
  } catch {
    ffmpegAvailable = false;
  }

  try {
    await execFileAsync('ffprobe', ['-version'], { timeout: 5000 });
    ffprobeAvailable = true;
  } catch {
    ffprobeAvailable = false;
  }

  return { ffmpegAvailable, ffprobeAvailable, ffmpegVersion };
}

function parseFrameRate(raw: string | undefined): number {
  if (!raw) return 30;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num / den)) {
      return Number((num / den).toFixed(2));
    }
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
}

export async function probeVideoMetadata(filePath: string): Promise<ProbedVideoInfo> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    { timeout: 15000 }
  );

  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      duration?: string;
    }>;
  };

  const streams = parsed.streams || [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  if (!videoStream || !videoStream.width || !videoStream.height) {
    if (!audioStream) {
      throw new Error('File tidak memiliki stream video maupun audio yang valid.');
    }
    const audioDuration = Number(parsed.format?.duration) || Number(audioStream.duration) || 0;
    if (!Number.isFinite(audioDuration) || audioDuration <= 0) {
      throw new Error('Tidak dapat membaca durasi file audio podcast.');
    }
    return {
      duration: Number(audioDuration.toFixed(2)),
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
      isAudioOnly: true,
      codec: audioStream.codec_name || 'audio',
    };
  }

  const rawDuration =
    Number(parsed.format?.duration) ||
    Number(videoStream.duration) ||
    0;

  if (!Number.isFinite(rawDuration) || rawDuration <= 0) {
    throw new Error('Tidak dapat membaca durasi video.');
  }

  return {
    duration: Number(rawDuration.toFixed(2)),
    width: videoStream.width,
    height: videoStream.height,
    fps: parseFrameRate(videoStream.avg_frame_rate || videoStream.r_frame_rate),
    hasAudio: Boolean(audioStream),
    isAudioOnly: false,
    codec: videoStream.codec_name || 'unknown',
  };
}

export interface RenderClipParams {
  inputPath: string;
  outputPath: string;
  workDir: string;
  clipId: string;
  startTime: number;
  endTime: number;
  srcWidth: number;
  srcHeight: number;
  hasAudio: boolean;
  isAudioOnly?: boolean;
  framingMode: FramingMode;
  subjectCenterX: number;
  cues: SubtitleCue[];
  subtitleOptions: SubtitleOptions;
  onProgress?: (percent: number, stageLabel: string) => void;
}

export async function renderClipWithFfmpeg(params: RenderClipParams): Promise<{
  width: number;
  height: number;
  fileSizeBytes: number;
  duration: number;
}> {
  const {
    inputPath,
    outputPath,
    workDir,
    clipId,
    startTime,
    endTime,
    srcWidth,
    srcHeight,
    hasAudio,
    isAudioOnly = false,
    framingMode,
    subjectCenterX,
    cues,
    subtitleOptions,
    onProgress,
  } = params;

  const duration = Math.max(0.5, Number((endTime - startTime).toFixed(3)));
  const assPath = path.join(workDir, `${clipId}.ass`);
  const assContent = generateAssContent(cues, subtitleOptions);
  await fs.writeFile(assPath, assContent, 'utf8');

  // Escape ASS path for FFmpeg filter syntax
  const escapedAssPath = assPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");

  const args: string[] = [
    '-y',
    '-ss', startTime.toFixed(3),
    '-i', inputPath,
  ];

  if (!hasAudio) {
    args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  }

  args.push(
    '-t', duration.toFixed(3),
    '-fflags', '+genpts',
    '-avoid_negative_ts', 'make_zero'
  );

  if (isAudioOnly) {
    const filterComplex = [
      `color=c=#0B132B:s=1080x1920:r=30:d=${duration.toFixed(3)}[bg]`,
      `[0:a:0]showwaves=s=920x260:mode=cline:rate=30:colors=#C9A45C[waves]`,
      `[bg][waves]overlay=(W-w)/2:620:shortest=1,setsar=1,ass='${escapedAssPath}'[vout]`,
    ].join(';');
    args.push('-filter_complex', filterComplex, '-map', '[vout]');
  } else if (framingMode === 'fit_blur') {
    const filterComplex = [
      `[0:v]split=2[bg][fg]`,
      `[bg]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=8:2,eq=brightness=-0.08,scale=1080:1920:flags=bilinear,setsar=1[bgblur]`,
      `[fg]scale=1080:1920:force_original_aspect_ratio=decrease,setsar=1[fgscaled]`,
      `[bgblur][fgscaled]overlay=(W-w)/2:(H-h)/2,ass='${escapedAssPath}'[vout]`,
    ].join(';');

    args.push('-filter_complex', filterComplex, '-map', '[vout]');
  } else {
    const geom = computeVerticalCropGeometry(srcWidth, srcHeight, subjectCenterX);
    const vf = `crop=${geom.cropW}:${geom.cropH}:${geom.cropX}:${geom.cropY},scale=1080:1920:flags=lanczos,setsar=1,ass='${escapedAssPath}'`;
    args.push('-vf', vf, '-map', '0:v:0');
  }

  if (hasAudio) {
    args.push(
      '-map', '0:a:0',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '48000',
      '-af', 'aresample=async=1:first_pts=0'
    );
  } else {
    args.push(
      '-map', '1:a:0',
      '-shortest',
      '-c:a', 'aac',
      '-b:a', '128k'
    );
  }

  args.push(
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '20',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-progress', 'pipe:1',
    '-nostats',
    outputPath
  );

  onProgress?.(5, 'Menyiapkan pemotongan & subtitle');

  await new Promise<void>((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderrTail = '';

    child.stdout.on('data', (chunk: Buffer) => {
      const lines = chunk.toString('utf8').split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = Number(line.slice('out_time_us='.length).trim());
          if (Number.isFinite(us) && us >= 0) {
            const elapsedSec = us / 1_000_000;
            const ratio = Math.min(0.95, Math.max(0.05, elapsedSec / duration));
            const pct = Math.round(ratio * 100);
            const stage = pct < 50
              ? 'Memotong video & menyinkronkan audio'
              : pct < 88
                ? 'Merender format 9:16 & subtitle'
                : 'Menyusun container MP4';
            onProgress?.(pct, stage);
          }
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2500);
    });

    child.on('error', (err) => {
      reject(new Error(`Gagal menjalankan FFmpeg: ${err.message}`));
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg berhenti dengan kode ${code}. Detail: ${stderrTail.trim().slice(-400)}`));
      }
    });
  }).finally(async () => {
    await fs.unlink(assPath).catch(() => {});
  });

  const stat = await fs.stat(outputPath);
  if (stat.size <= 0) {
    throw new Error('File MP4 hasil ekspor berukuran 0 byte.');
  }

  const probedOut = await probeVideoMetadata(outputPath);
  onProgress?.(100, 'Selesai');

  return {
    width: probedOut.width,
    height: probedOut.height,
    fileSizeBytes: stat.size,
    duration: probedOut.duration,
  };
}
