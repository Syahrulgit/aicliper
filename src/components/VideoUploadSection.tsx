import React, { useRef, useState } from 'react';
import { Upload, Film, Mic, Sparkles, AlertCircle, Trash2, Link2 } from 'lucide-react';
import type { RuntimeCapabilities, VideoMetadata, YouTubeVideoInfo } from '../types/clipper';
import {
  MAX_UPLOAD_BYTES,
  MAX_VIDEO_DURATION_SEC,
  formatFileSize,
  formatTimestamp,
} from '../utils/clipMath';

export type InputSourceTab = 'file' | 'youtube' | 'tiktok' | 'direct';

interface VideoUploadSectionProps {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  activeTab: InputSourceTab;
  sourceUrlInput: string;
  sourceNotice: string | null;
  onSourceUrlInputChange: (value: string) => void;
  onProcessSourceUrl: () => void;
  onTabChange: (tab: InputSourceTab) => void;
  capabilities: RuntimeCapabilities | null;
  video: VideoMetadata | null;
  youtubeInfo: YouTubeVideoInfo | null;
  youtubeUrlInput: string;
  onYouTubeUrlInputChange: (value: string) => void;
  onAnalyzeYouTubeUrl: () => void;
  directMediaUrl: string;
  onDirectMediaUrlChange: (value: string) => void;
  onImportMediaUrl: () => void;
  autoMode: boolean;
  onAutoModeChange: (auto: boolean) => void;
  isUploading: boolean;
  uploadProgress: number;
  uploadError: string | null;
  isAnalyzing: boolean;
  isExporting: boolean;
  pipelineProgress: number;
  pipelineStageLabel: string;
  analysisStatusText: string;
  analysisError: string | null;
  hasAnalysis: boolean;
  onFileSelected: (file: File) => void;
  onStartProcess: () => void;
  onDeleteSession: () => void;
}

export const VideoUploadSection: React.FC<VideoUploadSectionProps> = ({
  fileInputRef,
  activeTab,
  sourceUrlInput,
  sourceNotice,
  onSourceUrlInputChange,
  onProcessSourceUrl,
  onTabChange,
  capabilities,
  video,
  youtubeInfo,
  youtubeUrlInput,
  onYouTubeUrlInputChange,
  onAnalyzeYouTubeUrl,
  directMediaUrl,
  onDirectMediaUrlChange,
  onImportMediaUrl,
  autoMode,
  onAutoModeChange,
  isUploading,
  uploadProgress,
  uploadError,
  isAnalyzing,
  isExporting,
  pipelineProgress,
  pipelineStageLabel,
  analysisStatusText,
  analysisError,
  hasAnalysis,
  onFileSelected,
  onStartProcess,
  onDeleteSession,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const dropZoneRef = useRef<HTMLDivElement>(null);
  const [tiktokUrl, setTiktokUrl] = useState('');
  const [tiktokPreview, setTiktokPreview] = useState<{ title: string; authorName: string; thumbnailUrl: string; canonicalUrl: string; message: string } | null>(null);
  const [tiktokError, setTiktokError] = useState<string | null>(null);
  const [isLoadingTikTok, setIsLoadingTikTok] = useState(false);

  const handleTikTokPreview = async (event: React.FormEvent) => {
    event.preventDefault();
    setTiktokError(null);
    setTiktokPreview(null);
    setIsLoadingTikTok(true);
    try {
      const response = await fetch('/api/tiktok/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: tiktokUrl }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Pratinjau TikTok gagal dimuat.');
      setTiktokPreview(data);
    } catch (error) {
      setTiktokError(error instanceof Error ? error.message : 'Pratinjau TikTok gagal dimuat.');
    } finally {
      setIsLoadingTikTok(false);
    }
  };

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onFileSelected(files[0]);
  };

  const hasLoadedSource = Boolean(video || youtubeInfo);
  const isBusy = isUploading || isAnalyzing || isExporting;
  const showProgressBar = isBusy || pipelineProgress > 0;

  return (
    <section id="unggah" className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0B132B] text-balance">
            Ubah Podcast Menjadi Banyak Konten.
          </h1>
          <p className="mt-1.5 text-sm sm:text-base text-slate-600 max-w-2xl">
            Unggah file video/audio asli, atau masukkan tautan YouTube untuk menemukan momen terbaik. Untuk ekspor, lampirkan file sumber yang Anda miliki atau berizin.
          </p>
        </div>
        {hasLoadedSource && (
          <button
            type="button"
            onClick={onDeleteSession}
            className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] text-xs font-medium text-slate-700 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            <span>Hapus Sesi Sementara</span>
          </button>
        )}
      </div>

      {/* Pilihan sumber: file atau satu kolom tautan universal */}
      {!hasLoadedSource && (
        <div role="tablist" aria-label="Sumber podcast" className="mb-5 grid grid-cols-2 p-1 bg-slate-100 rounded-xl w-full sm:w-auto sm:inline-grid gap-1">
          <button type="button" role="tab" aria-selected={activeTab === 'file'} onClick={() => onTabChange('file')} className={`px-4 py-2 min-h-[44px] text-sm font-semibold rounded-lg ${activeTab === 'file' ? 'bg-[#0B132B] text-white' : 'text-slate-700'}`}>
            Unggah File
          </button>
          <button type="button" role="tab" aria-selected={activeTab !== 'file'} onClick={() => onTabChange('direct')} className={`px-4 py-2 min-h-[44px] text-sm font-semibold rounded-lg ${activeTab !== 'file' ? 'bg-[#0B132B] text-white' : 'text-slate-700'}`}>
            Tautan Video
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/quicktime,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,.mp4,.mov,.mp3,.m4a,.wav"
        className="sr-only"
        aria-label="Pilih file podcast MP4, MOV, MP3, M4A, atau WAV"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {!hasLoadedSource && activeTab === 'file' && (
        <div
          ref={dropZoneRef}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`border-2 border-dashed rounded-xl p-8 sm:p-12 text-center transition-colors ${
            isDragging
              ? 'border-[#C9A45C] bg-[#C9A45C]/10'
              : 'border-slate-300 bg-slate-50/70 hover:border-[#0B132B]/40'
          }`}
        >
          <div className="mx-auto w-12 h-12 rounded-xl bg-[#0B132B] text-[#E5C98B] flex items-center justify-center mb-4">
            <Upload className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-base sm:text-lg font-semibold text-[#0B132B]">
            Tarik dan lepaskan rekaman podcast Anda di sini
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm text-slate-600">
            Format MP4, MOV, MP3, M4A, atau WAV · Maksimal {formatFileSize(MAX_UPLOAD_BYTES)} · Durasi 5 detik – {Math.round(MAX_VIDEO_DURATION_SEC / 60)} menit
          </p>

          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full sm:w-auto px-6 py-3 min-h-[48px] bg-[#0B132B] hover:bg-[#162347] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              {isUploading ? `Mengunggah file (${uploadProgress}%)...` : 'Pilih File Podcast dari Perangkat'}
            </button>
          </div>

          <p className="mt-5 text-xs text-slate-500 max-w-xl mx-auto leading-relaxed">
            Biaya operasional Rp0 (kuota gratis AI &amp; pemrosesan FFmpeg lokal) · Penyimpanan sementara otomatis terhapus setelah 2 jam · Pastikan Anda memiliki hak atas konten yang diproses.
          </p>
        </div>
      )}

      {!hasLoadedSource && activeTab !== 'file' && (
        <div className="border border-slate-200 rounded-xl p-6 sm:p-8 bg-slate-50/70">
          <div className="max-w-2xl mx-auto">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-[#0B132B] text-[#E5C98B] flex items-center justify-center shrink-0">
                <Link2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-[#0B132B]">Masukkan Tautan Video</h2>
                <p className="text-xs sm:text-sm text-slate-600">Satu kolom untuk YouTube, TikTok, atau tautan langsung file video/audio.</p>
              </div>
            </div>
            <form onSubmit={(event) => { event.preventDefault(); onProcessSourceUrl(); }} className="mt-5 flex flex-col sm:flex-row gap-3">
              <input type="url" value={sourceUrlInput} onChange={(event) => onSourceUrlInputChange(event.target.value)} placeholder="Tempel tautan YouTube, TikTok, atau file MP4..." aria-label="Tautan video atau file media" className="flex-1 px-4 py-3 min-h-[48px] text-sm bg-white border border-slate-300 rounded-xl text-[#0B132B]" />
              <button type="submit" disabled={isUploading || isAnalyzing || !sourceUrlInput.trim()} className="px-6 py-3 min-h-[48px] bg-[#0B132B] disabled:opacity-60 text-white text-sm font-semibold rounded-xl">
                {isUploading ? 'Mengambil file...' : isAnalyzing ? 'Menganalisis...' : 'Lanjutkan'}
              </button>
            </form>
            {sourceNotice && (
              <div role="status" className="mt-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
                {sourceNotice}
              </div>
            )}
            <p className="mt-4 text-xs text-slate-500 leading-relaxed">
              AI mengenali jenis tautan secara otomatis. YouTube dapat dianalisis dari metadata/transkrip yang tersedia; TikTok dapat diperiksa pratinjaunya. Untuk membuat MP4, sumber harus berupa file media yang dapat diakses langsung dan Anda berhak menggunakannya.
            </p>
          </div>
        </div>
      )}

      {!hasLoadedSource && activeTab === 'youtube' && (
        <div className="border border-slate-200 rounded-xl p-6 sm:p-8 bg-slate-50/70">
          <div className="max-w-2xl mx-auto">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-[#0B132B] text-[#E5C98B] flex items-center justify-center shrink-0">
                <Link2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-[#0B132B]">
                  Analisis Podcast dari Tautan YouTube
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  AI menganalisis informasi dan transkrip yang tersedia secara resmi. File sumber berizin diperlukan untuk pemotongan.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                onAnalyzeYouTubeUrl();
              }}
              className="mt-5 flex flex-col sm:flex-row gap-3"
            >
              <div className="flex-1">
                <label htmlFor="youtube-url-input" className="sr-only">
                  Tautan Video YouTube
                </label>
                <input
                  id="youtube-url-input"
                  type="url"
                  value={youtubeUrlInput}
                  onChange={(e) => onYouTubeUrlInputChange(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full px-4 py-3 min-h-[48px] text-sm bg-white border border-slate-300 rounded-xl text-[#0B132B] placeholder:text-slate-400 focus:outline-none focus:border-[#0B132B]"
                />
              </div>
              <button
                type="submit"
                disabled={isAnalyzing || !capabilities?.geminiConfigured}
                className="px-6 py-3 min-h-[48px] bg-[#0B132B] hover:bg-[#162347] disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 text-[#E5C98B]" aria-hidden="true" />
                <span>{isAnalyzing ? 'Menganalisis...' : 'Analisis Momen'}</span>
              </button>
            </form>

            {isAnalyzing && analysisStatusText && (
              <p className="mt-3 text-xs text-[#9A742E] font-medium">
                {analysisStatusText}
              </p>
            )}

            <p className="mt-4 text-xs text-slate-500 leading-relaxed">
              Ketentuan sumber video: Aplikasi tidak mengakali proteksi YouTube untuk mengunduh stream secara tidak resmi. Setelah AI menemukan momen terbaik, lampirkan file video/audio asli yang Anda miliki izinnya (misalnya dari YouTube Studio) untuk memotong &amp; mengekspor MP4 9:16.
            </p>
          </div>
        </div>
      )}

      {!hasLoadedSource && activeTab === 'direct' && (
        <div className="border border-slate-200 rounded-xl p-6 sm:p-8 bg-slate-50/70">
          <div className="max-w-2xl mx-auto">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-[#0B132B] text-[#E5C98B] flex items-center justify-center shrink-0">
                <Link2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-[#0B132B]">Impor dari Tautan File Media</h2>
                <p className="text-xs sm:text-sm text-slate-600">Tempel tautan HTTPS langsung ke file video/audio dari penyimpanan yang didukung. File akan diambil ke server, diverifikasi, lalu masuk ke alur AI Clipper.</p>
              </div>
            </div>
            <form onSubmit={(event) => { event.preventDefault(); onImportMediaUrl(); }} className="mt-5 flex flex-col sm:flex-row gap-3">
              <input
                type="url"
                value={directMediaUrl}
                onChange={(event) => onDirectMediaUrlChange(event.target.value)}
                placeholder="https://storage.googleapis.com/.../video.mp4"
                aria-label="Tautan langsung file video atau audio"
                className="flex-1 px-4 py-3 min-h-[48px] text-sm bg-white border border-slate-300 rounded-xl text-[#0B132B]"
              />
              <button type="submit" disabled={isUploading || !directMediaUrl.trim()} className="px-6 py-3 min-h-[48px] bg-[#0B132B] disabled:opacity-60 text-white text-sm font-semibold rounded-xl">
                {isUploading ? 'Mengambil file...' : 'Ambil & Proses File'}
              </button>
            </form>
            <p className="mt-4 text-xs text-slate-500 leading-relaxed">
              Untuk keamanan, impor dibatasi ke domain penyimpanan yang didukung, HTTPS, ukuran unggahan maksimum, dan verifikasi FFprobe. Tautan halaman YouTube/TikTok atau halaman web biasa bukan tautan file langsung dan tidak akan diunduh.
            </p>
          </div>
        </div>
      )}

      {!hasLoadedSource && activeTab === 'tiktok' && (
        <div className="border border-slate-200 rounded-xl p-6 sm:p-8 bg-slate-50/70">
          <div className="max-w-2xl mx-auto">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-xl bg-[#0B132B] text-[#E5C98B] flex items-center justify-center shrink-0">
                <Link2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-[#0B132B]">Pratinjau Video TikTok</h2>
                <p className="text-xs sm:text-sm text-slate-600">Masukkan tautan video TikTok publik untuk mengenali sumber dan melihat metadata.</p>
              </div>
            </div>
            <form onSubmit={handleTikTokPreview} className="mt-5 flex flex-col sm:flex-row gap-3">
              <input
                type="url"
                value={tiktokUrl}
                onChange={(event) => setTiktokUrl(event.target.value)}
                placeholder="https://www.tiktok.com/@akun/video/..."
                aria-label="Tautan video TikTok"
                className="flex-1 px-4 py-3 min-h-[48px] text-sm bg-white border border-slate-300 rounded-xl text-[#0B132B]"
              />
              <button type="submit" disabled={isLoadingTikTok || !tiktokUrl.trim()} className="px-6 py-3 min-h-[48px] bg-[#0B132B] disabled:opacity-60 text-white text-sm font-semibold rounded-xl">
                {isLoadingTikTok ? 'Memeriksa...' : 'Periksa Tautan'}
              </button>
            </form>
            {tiktokError && <p role="alert" className="mt-3 text-sm text-red-700">{tiktokError}</p>}
            {tiktokPreview && (
              <div className="mt-5 p-4 rounded-xl border border-slate-200 bg-white">
                {tiktokPreview.thumbnailUrl && <img src={tiktokPreview.thumbnailUrl} alt="Sampul video TikTok" className="w-full max-h-64 object-contain rounded-lg bg-slate-100" />}
                <h3 className="mt-3 font-semibold text-[#0B132B]">{tiktokPreview.title}</h3>
                <p className="text-sm text-slate-600">{tiktokPreview.authorName}</p>
                <a href={tiktokPreview.canonicalUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm underline text-blue-700">Buka video TikTok</a>
                <p className="mt-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs leading-relaxed text-amber-900">{tiktokPreview.message}</p>
              </div>
            )}
            <p className="mt-4 text-xs text-slate-500 leading-relaxed">
              Batas tahap ini: TikTok publik dapat dikenali dan ditampilkan pratinjaunya melalui oEmbed resmi. Tautan saja belum menyediakan file video untuk analisis AI maupun ekspor MP4. Tidak ada pengunduhan stream atau pengakalan proteksi TikTok.
            </p>
          </div>
        </div>
      )}

      {video && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-[#0B132B] rounded-xl overflow-hidden">
            {video.isAudioOnly ? (
              <div className="p-6 sm:p-8 flex flex-col justify-between min-h-[240px] text-white">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-white/10 text-[#E5C98B] flex items-center justify-center shrink-0">
                    <Mic className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#E5C98B]">
                      Podcast Audio Terdeteksi
                    </p>
                    <p className="text-sm sm:text-base font-semibold truncate">
                      {video.originalName}
                    </p>
                  </div>
                </div>

                <p className="my-5 text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Saat diekspor ke MP4 9:16, mesin FFmpeg otomatis membuat latar visual 1080×1920 dengan gelombang audio dinamis dan subtitle sinkron.
                </p>

                <audio
                  key={video.streamUrl}
                  src={video.streamUrl}
                  controls
                  preload="metadata"
                  className="w-full"
                />
              </div>
            ) : (
              <video
                key={video.streamUrl}
                src={video.streamUrl}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[380px] object-contain bg-[#0B132B]"
              />
            )}
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-[#0B132B] text-[#E5C98B] flex items-center justify-center shrink-0">
                  {video.isAudioOnly ? (
                    <Mic className="w-5 h-5" aria-hidden="true" />
                  ) : (
                    <Film className="w-5 h-5" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[#0B132B] truncate" title={video.originalName}>
                    {video.originalName}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600 font-mono">
                    {formatFileSize(video.sizeBytes)} · {formatTimestamp(video.duration)}
                    {video.isAudioOnly ? ' · Audio Podcast' : ` · ${video.width}×${video.height}`}
                  </p>
                </div>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 py-3.5 border-y border-slate-200 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Durasi Total</dt>
                  <dd className="mt-0.5 font-semibold text-[#0B132B] font-mono">
                    {formatTimestamp(video.duration)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Format Output</dt>
                  <dd className="mt-0.5 font-semibold text-[#0B132B] font-mono">
                    1080 × 1920 (9:16)
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Codec Sumber</dt>
                  <dd className="mt-0.5 font-medium text-slate-800 font-mono">
                    {video.isAudioOnly ? video.codec : `${video.fps} fps · ${video.codec}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Saluran Audio</dt>
                  <dd className="mt-0.5 font-medium text-slate-800">
                    {video.hasAudio ? 'Tersedia (Sinkron)' : 'Tanpa audio (hening)'}
                  </dd>
                </div>
              </dl>

              {/* Mode Otomatis Selector */}
              <div className="mt-4">
                <p className="text-xs font-semibold text-[#0B132B] mb-1.5">
                  Pilihan Mode Pemrosesan
                </p>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onAutoModeChange(true)}
                    className={`py-2 px-3 min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      autoMode
                        ? 'bg-[#0B132B] text-white'
                        : 'text-slate-700 hover:text-[#0B132B]'
                    }`}
                  >
                    Mode Otomatis
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onAutoModeChange(false)}
                    className={`py-2 px-3 min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      !autoMode
                        ? 'bg-[#0B132B] text-white'
                        : 'text-slate-700 hover:text-[#0B132B]'
                    }`}
                  >
                    Tinjau Manual
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
                  {autoMode
                    ? 'Analisis AI langsung dilanjutkan pemotongan otomatis ke MP4 9:16 bersubtitle.'
                    : 'AI mencari kandidat klip terlebih dahulu agar Anda bisa menyesuaikan timestamp sebelum ekspor.'}
                </p>
              </div>

              {capabilities && !capabilities.ffmpegAvailable && (
                <div className="mt-3 flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    FFmpeg tidak terdeteksi di server runtime ini. Pemotongan dan ekspor video MP4 tidak dapat dilakukan.
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                disabled={isBusy || !capabilities?.geminiConfigured || (autoMode && !capabilities?.ffmpegAvailable)}
                onClick={onStartProcess}
                className="w-full px-5 py-3.5 min-h-[48px] bg-[#C9A45C] hover:bg-[#D6B572] disabled:opacity-60 text-[#0B132B] text-sm font-bold rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>
                  {isAnalyzing
                    ? 'Menganalisis Podcast...'
                    : isExporting
                      ? 'Memotong Klip 9:16...'
                      : hasAnalysis
                        ? 'Proses Ulang Podcast'
                        : 'Mulai Proses'}
                </span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="w-full px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-medium text-[#0B132B] bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
              >
                Ganti File Podcast
              </button>
            </div>
          </div>
        </div>
      )}

      {!video && youtubeInfo && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 aspect-video bg-[#0B132B] rounded-xl overflow-hidden">
            <iframe
              src={youtubeInfo.embedUrl}
              title={youtubeInfo.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-[#0B132B] text-[#E5C98B] flex items-center justify-center shrink-0">
                  <Link2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[#0B132B]">
                    {youtubeInfo.title}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600">
                    Channel: {youtubeInfo.authorName}
                    {youtubeInfo.estimatedDuration ? ` · Estimasi ${formatTimestamp(youtubeInfo.estimatedDuration)}` : ''}
                  </p>
                </div>
              </div>

              <div className="mt-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                {hasAnalysis
                  ? 'Podcast YouTube telah dianalisis oleh AI. Karena tautan YouTube tidak dapat diunduh secara langsung tanpa hak akses resmi, unggah file video/audio podcast yang Anda miliki izinnya agar FFmpeg dapat memotong klip MP4 9:16 secara otomatis.'
                  : isAnalyzing
                    ? 'AI sedang menganalisis tautan dan transkrip yang tersedia. Setelah kandidat klip siap, lampirkan file video/audio asli yang Anda miliki izinnya.'
                    : 'Analisis tautan untuk mencari momen terbaik, lalu lampirkan file video/audio asli berizin untuk dipotong FFmpeg.'}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <button
                type="button"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="w-full px-4 py-3 min-h-[48px] bg-[#C9A45C] hover:bg-[#D6B572] disabled:opacity-60 text-[#0B132B] text-sm font-bold rounded-xl flex items-center justify-center gap-2 text-center leading-snug transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {isUploading
                    ? `Mengunggah file (${uploadProgress}%)...`
                    : 'Lampirkan File Video / Audio untuk Potong'}
                </span>
              </button>

              <button
                type="button"
                disabled={isAnalyzing || !capabilities?.geminiConfigured}
                onClick={onAnalyzeYouTubeUrl}
                className="w-full px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-medium text-[#0B132B] bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
              >
                {isAnalyzing ? 'Sedang Menganalisis...' : 'Analisis Ulang Tautan YouTube'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified Process Status & Percentage Progress */}
      {showProgressBar && (
        <div className="mt-5 p-4 rounded-xl bg-slate-50 border border-slate-200" aria-live="polite">
          <div className="flex items-center justify-between gap-3 text-xs sm:text-sm">
            <span className="font-semibold text-[#0B132B]">
              {pipelineStageLabel}
            </span>
            <span className="font-mono font-semibold text-[#9A742E] shrink-0">
              {pipelineProgress}%
            </span>
          </div>
          <div className="mt-2 w-full h-2 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#C9A45C] transition-[width] duration-300"
              style={{ width: `${Math.min(100, Math.max(0, pipelineProgress))}%` }}
            />
          </div>
          {isAnalyzing && analysisStatusText && (
            <p className="mt-2 text-xs text-slate-600">{analysisStatusText}</p>
          )}
        </div>
      )}

      {(uploadError || analysisError) && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>{uploadError || analysisError}</div>
        </div>
      )}
    </section>
  );
};
