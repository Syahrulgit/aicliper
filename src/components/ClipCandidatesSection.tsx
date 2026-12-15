import React, { useState } from 'react';
import { Scissors, Check, AlertCircle, ChevronDown, ChevronUp, Copy } from 'lucide-react';
import type {
  ClipCandidate,
  FramingMode,
  SubtitleOptions,
  VideoAnalysisResult,
} from '../types/clipper';
import {
  formatTimestamp,
  parseTimestampInput,
  validateClipTimestamps,
} from '../utils/clipMath';

interface ClipCandidatesSectionProps {
  analysis: VideoAnalysisResult | null;
  videoDuration: number;
  isLandscape: boolean;
  isAudioOnly?: boolean;
  hasLocalFile: boolean;
  isUploadingFile: boolean;
  clips: ClipCandidate[];
  selectedIds: string[];
  framingMode: FramingMode;
  subtitleOptions: SubtitleOptions;
  isExporting: boolean;
  exportError: string | null;
  ffmpegAvailable: boolean;
  onToggleSelect: (clipId: string) => void;
  onUpdateTimestamp: (clipId: string, field: 'startTime' | 'endTime', value: number) => void;
  onFramingModeChange: (mode: FramingMode) => void;
  onSubtitleOptionsChange: (options: SubtitleOptions) => void;
  onAttachFileForExport: () => void;
  onExportClips: () => void;
}

export const ClipCandidatesSection: React.FC<ClipCandidatesSectionProps> = ({
  analysis,
  videoDuration,
  isLandscape,
  isAudioOnly = false,
  hasLocalFile,
  isUploadingFile,
  clips,
  selectedIds,
  framingMode,
  subtitleOptions,
  isExporting,
  exportError,
  ffmpegAvailable,
  onToggleSelect,
  onUpdateTimestamp,
  onFramingModeChange,
  onSubtitleOptionsChange,
  onAttachFileForExport,
  onExportClips,
}) => {
  const [expandedTranscripts, setExpandedTranscripts] = useState<Record<string, boolean>>({});
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!analysis) {
    return null;
  }

  const toggleTranscript = (id: string) => {
    setExpandedTranscripts((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopyCaption = async (clip: ClipCandidate) => {
    const hashtagsText = (clip.hashtags ?? []).join(' ');
    const fullText = [clip.caption ?? '', hashtagsText].filter(Boolean).join('\n\n');
    if (!fullText) return;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedId(clip.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === clip.id ? null : prev));
      }, 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const commitTimestampInput = (
    clipId: string,
    field: 'startTime' | 'endTime',
    raw: string,
    fallback: number
  ) => {
    const key = `${clipId}-${field}`;
    const parsed = parseTimestampInput(raw);
    if (parsed !== null) {
      const clamped = Math.max(0, Math.min(videoDuration, Number(parsed.toFixed(1))));
      onUpdateTimestamp(clipId, field, clamped);
    } else {
      onUpdateTimestamp(clipId, field, fallback);
    }
    setDraftInputs((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const nudgeTimestamp = (
    clip: ClipCandidate,
    field: 'startTime' | 'endTime',
    delta: number
  ) => {
    const nextVal = Math.max(0, Math.min(videoDuration, Number((clip[field] + delta).toFixed(1))));
    onUpdateTimestamp(clip.id, field, nextVal);
  };

  const selectedClips = clips.filter((c) => selectedIds.includes(c.id));
  const hasInvalidSelected = selectedClips.some(
    (c) => !validateClipTimestamps(c.startTime, c.endTime, videoDuration).valid
  );

  return (
    <section id="kandidat" className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pb-6 border-b border-slate-200">
        <div className="max-w-3xl">
          <h2 className="text-xl sm:text-2xl font-bold text-[#0B132B]">
            Kandidat Klip Terbaik ({clips.length})
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Topik: <span className="font-medium text-[#0B132B]">{analysis.topic}</span>
            <span aria-hidden="true"> · </span>
            Pembicara: <span className="font-medium text-[#0B132B]">{analysis.speakers}</span>
            <span aria-hidden="true"> · </span>
            Bahasa: <span className="font-medium text-[#0B132B]">{analysis.detectedLanguage}</span>
          </p>
          {analysis.overallSummary && (
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              {analysis.overallSummary}
            </p>
          )}
        </div>

        <div className="text-xs sm:text-sm text-[#0B132B] bg-slate-50 border border-slate-200 rounded-xl p-3.5 lg:max-w-sm">
          <p className="font-semibold text-[#0B132B]">Catatan Framing 9:16</p>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">
            {isAudioOnly
              ? 'Podcast audio akan dirender ke kanvas vertikal 1080×1920 berlatar biru malam dengan gelombang suara emas dan subtitle tersinkronisasi.'
              : analysis.framingNote}
          </p>
        </div>
      </div>

      {/* Candidate Cards */}
      <div className="mt-6 space-y-4">
        {clips.map((clip, index) => {
          const isSelected = selectedIds.includes(clip.id);
          const validation = validateClipTimestamps(clip.startTime, clip.endTime, videoDuration);
          const isTranscriptOpen = Boolean(expandedTranscripts[clip.id]);
          const hasCaptionOrHashtags = Boolean(clip.caption || (clip.hashtags && clip.hashtags.length > 0));

          const startKey = `${clip.id}-startTime`;
          const endKey = `${clip.id}-endTime`;
          const startDisplay =
            draftInputs[startKey] !== undefined
              ? draftInputs[startKey]
              : formatTimestamp(clip.startTime);
          const endDisplay =
            draftInputs[endKey] !== undefined
              ? draftInputs[endKey]
              : formatTimestamp(clip.endTime);

          return (
            <article
              key={clip.id}
              className={`rounded-xl border p-4 sm:p-5 transition-colors ${
                isSelected
                  ? 'border-[#0B132B] bg-slate-50/60'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={isSelected ? `Batalkan pilihan ${clip.title}` : `Pilih ${clip.title}`}
                    onClick={() => onToggleSelect(clip.id)}
                    className={`mt-0.5 w-11 h-11 sm:w-9 sm:h-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0B132B] border-[#0B132B] text-[#E5C98B]'
                        : 'bg-white border-slate-300 text-transparent hover:border-[#0B132B]'
                    }`}
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                      <span className="font-semibold text-[#9A742E]">
                        Kandidat {index + 1}
                      </span>
                      {clip.category && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#0B132B]">{clip.category}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        Skor AI {clip.score}/100
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        Durasi {formatTimestamp(validation.duration)} ({validation.duration.toFixed(1)} dtk)
                      </span>
                    </div>
                    <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0B132B]">
                      {clip.title}
                    </h3>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-7 space-y-2.5 text-sm">
                  {clip.hook && (
                    <p className="text-[#0B132B]">
                      <span className="font-semibold">Hook pembuka: </span>
                      <span className="italic">&ldquo;{clip.hook}&rdquo;</span>
                    </p>
                  )}
                  <p className="text-slate-700 leading-relaxed">
                    <span className="font-semibold text-[#0B132B]">Ringkasan: </span>
                    {clip.summary}
                  </p>
                  <p className="text-slate-600 leading-relaxed">
                    <span className="font-semibold text-[#0B132B]">Alasan dipilih: </span>
                    {clip.reason}
                  </p>

                  {hasCaptionOrHashtags && (
                    <div className="mt-2 p-3 rounded-lg bg-white border border-slate-200 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0B132B]">
                          Rekomendasi Caption &amp; Hashtag
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyCaption(clip)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#9A742E] hover:text-[#0B132B] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{copiedId === clip.id ? 'Tersalin' : 'Salin'}</span>
                        </button>
                      </div>
                      {clip.caption && (
                        <p className="text-slate-700 leading-relaxed">{clip.caption}</p>
                      )}
                      {clip.hashtags && clip.hashtags.length > 0 && (
                        <p className="font-mono text-[#0B132B]">
                          {clip.hashtags.join(' ')}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => toggleTranscript(clip.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B132B] hover:text-[#9A742E] py-1.5 cursor-pointer"
                    >
                      <span>{isTranscriptOpen ? 'Sembunyikan Transkrip' : 'Lihat Transkrip Ucapan'}</span>
                      {isTranscriptOpen ? (
                        <ChevronUp className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                    {isTranscriptOpen && (
                      <div className="mt-1.5 p-3 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-slate-700 leading-relaxed">
                        {clip.transcript || 'Transkrip tidak tersedia.'}
                      </div>
                    )}
                  </div>
                </div>

                {/* Editable Timestamps */}
                <div className="md:col-span-5 bg-white border border-slate-200 rounded-xl p-3.5 self-start">
                  <p className="text-xs font-semibold text-[#0B132B] mb-3">
                    Sesuaikan Timestamp (MM:SS)
                  </p>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor={`start-${clip.id}`}
                        className="block text-xs text-slate-500 mb-1"
                      >
                        Mulai
                      </label>
                      <input
                        id={`start-${clip.id}`}
                        type="text"
                        value={startDisplay}
                        onChange={(e) =>
                          setDraftInputs((prev) => ({ ...prev, [startKey]: e.target.value }))
                        }
                        onBlur={(e) =>
                          commitTimestampInput(clip.id, 'startTime', e.target.value, clip.startTime)
                        }
                        className="w-full px-3 py-2 min-h-[40px] text-sm font-mono text-[#0B132B] bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B132B]"
                      />
                      <div className="mt-1.5 flex gap-1">
                        <button
                          type="button"
                          onClick={() => nudgeTimestamp(clip, 'startTime', -1)}
                          className="flex-1 py-1.5 min-h-[34px] text-xs font-mono bg-slate-100 hover:bg-slate-200 rounded text-[#0B132B] cursor-pointer"
                        >
                          -1d
                        </button>
                        <button
                          type="button"
                          onClick={() => nudgeTimestamp(clip, 'startTime', 1)}
                          className="flex-1 py-1.5 min-h-[34px] text-xs font-mono bg-slate-100 hover:bg-slate-200 rounded text-[#0B132B] cursor-pointer"
                        >
                          +1d
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor={`end-${clip.id}`}
                        className="block text-xs text-slate-500 mb-1"
                      >
                        Selesai
                      </label>
                      <input
                        id={`end-${clip.id}`}
                        type="text"
                        value={endDisplay}
                        onChange={(e) =>
                          setDraftInputs((prev) => ({ ...prev, [endKey]: e.target.value }))
                        }
                        onBlur={(e) =>
                          commitTimestampInput(clip.id, 'endTime', e.target.value, clip.endTime)
                        }
                        className="w-full px-3 py-2 min-h-[40px] text-sm font-mono text-[#0B132B] bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B132B]"
                      />
                      <div className="mt-1.5 flex gap-1">
                        <button
                          type="button"
                          onClick={() => nudgeTimestamp(clip, 'endTime', -1)}
                          className="flex-1 py-1.5 min-h-[34px] text-xs font-mono bg-slate-100 hover:bg-slate-200 rounded text-[#0B132B] cursor-pointer"
                        >
                          -1d
                        </button>
                        <button
                          type="button"
                          onClick={() => nudgeTimestamp(clip, 'endTime', 1)}
                          className="flex-1 py-1.5 min-h-[34px] text-xs font-mono bg-slate-100 hover:bg-slate-200 rounded text-[#0B132B] cursor-pointer"
                        >
                          +1d
                        </button>
                      </div>
                    </div>
                  </div>

                  {!validation.valid && validation.error && (
                    <p className="mt-2.5 text-xs text-red-700 font-medium">
                      {validation.error}
                    </p>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Subtitle & Framing Options + Export CTA */}
      <div className="mt-7 pt-6 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
        <div className={isAudioOnly ? 'lg:col-span-6' : 'lg:col-span-4'}>
          <p className="text-xs font-semibold text-[#0B132B] mb-2">
            Posisi Subtitle (Zona Aman 9:16)
          </p>
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              [
                { value: 'bottom', label: 'Bawah' },
                { value: 'middle', label: 'Tengah' },
                { value: 'top', label: 'Atas' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  onSubtitleOptionsChange({ ...subtitleOptions, position: opt.value })
                }
                className={`py-2 px-3 min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  subtitleOptions.position === opt.value
                    ? 'bg-[#0B132B] text-white'
                    : 'text-slate-700 hover:text-[#0B132B]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className={isAudioOnly ? 'lg:col-span-6' : 'lg:col-span-4'}>
          <p className="text-xs font-semibold text-[#0B132B] mb-2">
            Ukuran Teks Subtitle
          </p>
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              [
                { value: 'small', label: 'Kecil' },
                { value: 'medium', label: 'Sedang' },
                { value: 'large', label: 'Besar' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  onSubtitleOptionsChange({ ...subtitleOptions, size: opt.value })
                }
                className={`py-2 px-3 min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  subtitleOptions.size === opt.value
                    ? 'bg-[#0B132B] text-white'
                    : 'text-slate-700 hover:text-[#0B132B]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {!isAudioOnly && (
          <div className="lg:col-span-4">
            <p className="text-xs font-semibold text-[#0B132B] mb-2">
              Framing Vertikal 9:16
            </p>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => onFramingModeChange('crop_9_16')}
                className={`py-2 px-2.5 min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate ${
                  framingMode === 'crop_9_16'
                    ? 'bg-[#0B132B] text-white'
                    : 'text-slate-700 hover:text-[#0B132B]'
                }`}
              >
                Crop Fokus
              </button>
              <button
                type="button"
                onClick={() => onFramingModeChange('fit_blur')}
                className={`py-2 px-2.5 min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate ${
                  framingMode === 'fit_blur'
                    ? 'bg-[#0B132B] text-white'
                    : 'text-slate-700 hover:text-[#0B132B]'
                }`}
              >
                Bingkai Aman
              </button>
            </div>
          </div>
        )}
      </div>

      {!isAudioOnly && isLandscape && framingMode === 'crop_9_16' && (
        <p className="mt-3 text-xs text-slate-600">
          Info: Mode Crop Fokus menjaga pembicara tetap di tengah frame 1080×1920. Pilih &ldquo;Bingkai Aman&rdquo; bila ingin menampilkan seluruh lebar frame horizontal tanpa memotong sisi kiri/kanan.
        </p>
      )}

      {!hasLocalFile && (
        <div className="mt-5 p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
            Analisis dan timestamp klip sudah siap. Lampirkan file video/audio asli yang Anda miliki atau berizin (misalnya dari YouTube Studio) agar FFmpeg dapat memotong dan mengekspor MP4 9:16.
          </p>
          <button
            type="button"
            disabled={isUploadingFile}
            onClick={onAttachFileForExport}
            className="px-4 py-2.5 min-h-[44px] bg-[#0B132B] hover:bg-[#162347] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isUploadingFile ? 'Mengunggah File...' : 'Lampirkan File Asli Berizin'}
          </button>
        </div>
      )}

      <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <p className="text-sm text-slate-600">
          {selectedClips.length} dari {clips.length} klip dipilih untuk diekspor ke MP4 9:16.
        </p>

        <button
          type="button"
          disabled={
            !hasLocalFile ||
            isExporting ||
            selectedClips.length === 0 ||
            hasInvalidSelected ||
            !ffmpegAvailable
          }
          onClick={onExportClips}
          className="w-full sm:w-auto px-7 py-3.5 min-h-[48px] bg-[#C9A45C] hover:bg-[#D6B572] disabled:opacity-50 text-[#0B132B] text-sm font-bold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Scissors className="w-4 h-4" aria-hidden="true" />
          <span>
            {isExporting
              ? 'Memproses Klip MP4...'
              : `Potong & Ekspor ${selectedClips.length} Klip MP4`}
          </span>
        </button>
      </div>

      {exportError && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>{exportError}</div>
        </div>
      )}
    </section>
  );
};
