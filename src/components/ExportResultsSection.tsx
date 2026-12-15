import React, { useRef, useState } from 'react';
import {
  Download,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Play,
  Pause,
  Archive,
  Copy,
} from 'lucide-react';
import type { ExportJobState, ExportedClipItem } from '../types/clipper';
import { formatFileSize, formatTimestamp } from '../utils/clipMath';

interface ExportResultsSectionProps {
  job: ExportJobState | null;
}

const ExportedClipCard: React.FC<{ item: ExportedClipItem }> = ({ item }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);

  const isReady = item.status === 'completed' && Boolean(item.downloadUrl) && Boolean(item.streamUrl);
  const hasCaptionOrTags = Boolean(item.caption || (item.hashtags && item.hashtags.length > 0));

  const handleTogglePlay = async () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      try {
        await el.play();
      } catch {
        // Ignore browser autoplay restrictions
      }
    } else {
      el.pause();
    }
  };

  const handleCopy = async () => {
    const hashtagsText = (item.hashtags ?? []).join(' ');
    const fullText = [item.caption ?? '', hashtagsText].filter(Boolean).join('\n\n');
    if (!fullText) return;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedCaption(true);
      window.setTimeout(() => setCopiedCaption(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <article className="border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between bg-slate-50/40">
      <div>
        {/* 9:16 Preview Player */}
        <div className="w-full bg-[#0B132B] flex items-center justify-center overflow-hidden">
          {isReady ? (
            <video
              ref={videoRef}
              src={item.streamUrl}
              controls
              playsInline
              preload="metadata"
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              className="aspect-[9/16] h-[440px] max-w-full object-contain bg-[#0B132B]"
            />
          ) : item.status === 'failed' ? (
            <div className="p-6 text-center text-red-200">
              <AlertCircle className="w-8 h-8 mx-auto mb-2 text-red-400" aria-hidden="true" />
              <p className="text-sm font-semibold text-white">Gagal Membuat Klip</p>
              <p className="mt-1 text-xs text-red-200">
                {item.error || 'Terjadi kesalahan saat merender MP4.'}
              </p>
            </div>
          ) : (
            <div className="p-6 text-center text-white">
              <Loader2 className="w-8 h-8 mx-auto mb-3 animate-spin text-[#E5C98B]" aria-hidden="true" />
              <p className="text-sm font-semibold">{item.stageLabel}</p>
              <p className="mt-1 text-xs font-mono text-[#E5C98B]">{item.progress}%</p>
            </div>
          )}
        </div>

        <div className="p-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-slate-600">
            {typeof item.score === 'number' && (
              <>
                <span className="font-semibold text-[#9A742E]">Skor AI {item.score}/100</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>Durasi {formatTimestamp(item.duration)}</span>
            <span aria-hidden="true">·</span>
            <span>
              Sumber {formatTimestamp(item.startTime)}–{formatTimestamp(item.endTime)}
            </span>
          </div>

          <h3 className="mt-1.5 text-base font-bold text-[#0B132B] leading-snug">
            {item.title}
          </h3>

          {isReady ? (
            <p className="mt-1.5 text-xs text-slate-600 font-mono flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>
                {item.width}×{item.height} · {formatFileSize(item.fileSizeBytes)} · MP4
              </span>
            </p>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500">{item.stageLabel}</p>
          )}

          {hasCaptionOrTags && (
            <div className="mt-3 p-2.5 rounded-lg bg-white border border-slate-200 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#0B132B]">Caption &amp; Hashtag</span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#9A742E] hover:text-[#0B132B] cursor-pointer"
                >
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>{copiedCaption ? 'Tersalin' : 'Salin'}</span>
                </button>
              </div>
              {item.caption && (
                <p className="text-slate-700 line-clamp-2">{item.caption}</p>
              )}
              {item.hashtags && item.hashtags.length > 0 && (
                <p className="font-mono text-[#0B132B] truncate">
                  {item.hashtags.join(' ')}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="p-4 pt-0 flex flex-col sm:flex-row gap-2">
        {isReady ? (
          <>
            <button
              type="button"
              onClick={handleTogglePlay}
              className="flex-1 px-3 py-3 min-h-[44px] bg-white border border-slate-300 hover:border-[#0B132B] text-[#0B132B] text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{isPlaying ? 'Jeda' : 'Putar Pratinjau'}</span>
            </button>
            <a
              href={item.downloadUrl}
              download
              className="flex-1 px-3 py-3 min-h-[44px] bg-[#0B132B] hover:bg-[#162347] text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#E5C98B]" aria-hidden="true" />
              <span>Unduh MP4</span>
            </a>
          </>
        ) : (
          <button
            type="button"
            disabled
            className="w-full px-4 py-3 min-h-[44px] bg-slate-200 text-slate-500 text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-not-allowed whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>{item.status === 'failed' ? 'Ekspor Gagal' : 'Menunggu File Selesai...'}</span>
          </button>
        )}
      </div>
    </article>
  );
};

export const ExportResultsSection: React.FC<ExportResultsSectionProps> = ({ job }) => {
  if (!job) {
    return null;
  }

  const completedCount = job.items.filter((item) => item.status === 'completed').length;

  return (
    <section id="hasil" className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-[#0B132B]">
            Hasil Klip Podcast (9:16 MP4)
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {job.status === 'processing'
              ? `Memotong video dan merender subtitle sinkron (${job.overallProgress}%)`
              : job.status === 'completed'
                ? `${completedCount} klip siap diputar dan diunduh.`
                : 'Pemrosesan klip mengalami kendala. Periksa pesan kesalahan di bawah.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono text-sm font-semibold text-[#0B132B]">
            {job.overallProgress}% selesai
          </span>
          {completedCount > 0 && (
            <a
              href={`/api/jobs/${job.jobId}/download-all`}
              download
              className="px-4 py-2.5 min-h-[44px] bg-[#C9A45C] hover:bg-[#D6B572] text-[#0B132B] text-xs sm:text-sm font-bold rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Archive className="w-4 h-4" aria-hidden="true" />
              <span>Unduh Semua Klip (ZIP)</span>
            </a>
          )}
        </div>
      </div>

      {/* Overall Progress Bar */}
      <div className="mt-4 w-full h-2 bg-slate-100 rounded-full overflow-hidden">
        <div
          className="h-full bg-[#C9A45C] transition-[width] duration-300"
          style={{ width: `${Math.min(100, Math.max(0, job.overallProgress))}%` }}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {job.items.map((item) => (
          <ExportedClipCard key={item.clipId} item={item} />
        ))}
      </div>
    </section>
  );
};
