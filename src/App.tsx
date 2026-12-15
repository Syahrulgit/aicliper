import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClipCandidate,
  ExportJobState,
  FramingMode,
  RuntimeCapabilities,
  SubtitleOptions,
  VideoAnalysisResult,
  VideoMetadata,
  YouTubeVideoInfo,
} from './types/clipper';
import { validateVideoFileSelection } from './utils/clipMath';
import { parseYouTubeUrl } from './utils/youtube';
import { parseJsonResponse } from './utils/api';
import { TopBar } from './components/TopBar';
import { VideoUploadSection, type InputSourceTab } from './components/VideoUploadSection';
import { ClipCandidatesSection } from './components/ClipCandidatesSection';
import { ExportResultsSection } from './components/ExportResultsSection';

const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB per chunk to stay well under proxy body limits

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<InputSourceTab>('file');
  const [capabilities, setCapabilities] = useState<RuntimeCapabilities | null>(null);
  const [video, setVideo] = useState<VideoMetadata | null>(null);
  const [youtubeInfo, setYoutubeInfo] = useState<YouTubeVideoInfo | null>(null);
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [directMediaUrl, setDirectMediaUrl] = useState('');
  const [sourceUrlInput, setSourceUrlInput] = useState('');
  const [sourceNotice, setSourceNotice] = useState<string | null>(null);
  const [youtubeJobId, setYoutubeJobId] = useState<string | null>(null);

  const [autoMode, setAutoMode] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStatusText, setAnalysisStatusText] = useState('');
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<VideoAnalysisResult | null>(null);
  const [clips, setClips] = useState<ClipCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [framingMode, setFramingMode] = useState<FramingMode>('crop_9_16');
  const [subtitleOptions, setSubtitleOptions] = useState<SubtitleOptions>({
    position: 'bottom',
    size: 'medium',
  });

  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportJob, setExportJob] = useState<ExportJobState | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => parseJsonResponse<RuntimeCapabilities>(res, 'Gagal memeriksa server'))
      .then((data) => setCapabilities(data))
      .catch(() => {});
  }, []);

  const triggerExportForClips = useCallback(
    async (
      targetVideo: VideoMetadata,
      clipsToExport: ClipCandidate[],
      targetFraming: FramingMode,
      targetSubtitles: SubtitleOptions
    ) => {
      if (clipsToExport.length === 0) return;

      setExportError(null);
      setIsExporting(true);

      try {
        const res = await fetch(`/api/videos/${targetVideo.videoId}/export`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clips: clipsToExport,
            framingMode: targetFraming,
            subtitleOptions: targetSubtitles,
          }),
        });
        const data = await parseJsonResponse<ExportJobState>(
          res,
          'Gagal memulai pemotongan klip.'
        );
        setExportJob(data);
        window.setTimeout(() => {
          document.getElementById('hasil')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 150);
      } catch (err) {
        setExportError(err instanceof Error ? err.message : 'Gagal memproses ekspor klip.');
        setIsExporting(false);
      }
    },
    []
  );

  const handleAnalysisReady = useCallback(
    (result: VideoAnalysisResult, shouldAutoExport: boolean, currentVideo: VideoMetadata | null) => {
      setAnalysis(result);
      setClips(result.clips);
      setSelectedIds(result.clips.map((c) => c.id));
      setIsAnalyzing(false);
      setAnalysisStatusText('');

      if (shouldAutoExport && currentVideo && capabilities?.ffmpegAvailable && result.clips.length > 0) {
        void triggerExportForClips(currentVideo, result.clips, framingMode, subtitleOptions);
      }
    },
    [capabilities?.ffmpegAvailable, framingMode, subtitleOptions, triggerExportForClips]
  );

  // Poll local-video/audio analysis status
  useEffect(() => {
    if (!isAnalyzing || !video || youtubeJobId) return;
    let active = true;

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/videos/${video.videoId}/analysis-status`);
        const data = await parseJsonResponse<{
          status: 'idle' | 'analyzing' | 'done' | 'error';
          message?: string;
          result?: VideoAnalysisResult;
          error?: string;
        }>(res, 'Gagal memeriksa status analisis');

        if (!active) return;
        if (data.message) setAnalysisStatusText(data.message);

        if (data.status === 'done' && data.result) {
          handleAnalysisReady(data.result, autoMode, video);
        } else if (data.status === 'error') {
          setAnalysisError(data.error || data.message || 'Analisis podcast gagal dijalankan.');
          setIsAnalyzing(false);
          setAnalysisStatusText('');
        }
      } catch {
        // Ignore transient poll glitches
      }
    }, 1500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isAnalyzing, video, youtubeJobId, autoMode, handleAnalysisReady]);

  // Poll YouTube URL analysis status
  useEffect(() => {
    if (!isAnalyzing || !youtubeJobId) return;
    let active = true;

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/youtube/jobs/${youtubeJobId}`);
        const data = await parseJsonResponse<{
          status: 'analyzing' | 'done' | 'error';
          message?: string;
          youtubeInfo?: YouTubeVideoInfo;
          result?: VideoAnalysisResult;
          error?: string;
        }>(res, 'Gagal memeriksa status analisis YouTube');

        if (!active) return;
        if (data.message) setAnalysisStatusText(data.message);
        if (data.youtubeInfo) setYoutubeInfo(data.youtubeInfo);

        if (data.status === 'done' && data.result) {
          setYoutubeJobId(null);
          if (data.youtubeInfo) setYoutubeInfo(data.youtubeInfo);
          handleAnalysisReady(data.result, false, null);
        } else if (data.status === 'error') {
          setAnalysisError(data.error || data.message || 'Analisis tautan YouTube gagal.');
          setIsAnalyzing(false);
          setYoutubeJobId(null);
          setAnalysisStatusText('');
        }
      } catch {
        // Ignore transient poll glitches
      }
    }, 1500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isAnalyzing, youtubeJobId, autoMode, handleAnalysisReady]);

  // Poll export job progress while processing
  useEffect(() => {
    if (!exportJob || exportJob.status !== 'processing') return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs/${exportJob.jobId}`);
        if (res.ok) {
          const updated = await parseJsonResponse<ExportJobState>(res, 'Gagal memeriksa progres ekspor');
          setExportJob(updated);
          if (updated.status !== 'processing') {
            setIsExporting(false);
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 800);
    return () => window.clearInterval(timer);
  }, [exportJob]);

  const cleanupRemoteSession = async (videoId: string) => {
    await fetch(`/api/videos/${videoId}`, { method: 'DELETE' }).catch(() => {});
  };

  const handleResetSession = async () => {
    if (video) {
      await cleanupRemoteSession(video.videoId);
    }
    setVideo(null);
    setYoutubeInfo(null);
    setYoutubeUrlInput('');
    setYoutubeJobId(null);
    setUploadProgress(0);
    setUploadError(null);
    setAnalysis(null);
    setClips([]);
    setSelectedIds([]);
    setAnalysisError(null);
    setExportJob(null);
    setExportError(null);
    setIsExporting(false);
    setIsAnalyzing(false);
    setAnalysisStatusText('');
  };

  const handleImportMediaUrl = async (sourceUrl = directMediaUrl, autoStart = false) => {
    setUploadError(null);
    setAnalysisError(null);
    setExportError(null);
    if (!sourceUrl.trim()) {
      setUploadError('Masukkan tautan file media.');
      return;
    }
    if (video) await cleanupRemoteSession(video.videoId);
    setIsUploading(true);
    setUploadProgress(10);
    setAnalysis(null);
    setClips([]);
    setSelectedIds([]);
    setExportJob(null);
    setYoutubeInfo(null);
    setYoutubeJobId(null);
    try {
      const response = await fetch('/api/videos/import-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: sourceUrl.trim() }),
      });
      const imported = await parseJsonResponse<VideoMetadata>(response, 'Gagal mengambil file dari tautan.');
      setVideo(imported);
      setUploadProgress(100);
      setFramingMode('crop_9_16');
      if (autoStart) {
        setIsAnalyzing(true);
        setAnalysisStatusText('File sumber berhasil diambil. AI mulai mencari momen terbaik...');
        const analysisResponse = await fetch(`/api/videos/${imported.videoId}/analyze`, { method: 'POST' });
        await parseJsonResponse<{ status: 'analyzing' | 'done' | 'error'; message?: string }>(
          analysisResponse,
          'File berhasil diambil, tetapi analisis AI gagal dimulai.'
        );
      }
    } catch (error) {
      setIsAnalyzing(false);
      setAnalysisStatusText('');
      setUploadError(error instanceof Error ? error.message : 'Gagal mengimpor media dari tautan.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    setUploadError(null);
    setAnalysisError(null);
    setExportError(null);
    setUploadProgress(0);

    const clientErr = validateVideoFileSelection({
      name: file.name,
      type: file.type,
      size: file.size,
    });
    if (clientErr) {
      setUploadError(clientErr);
      return;
    }

    const preserveYoutubeAnalysis = Boolean(youtubeInfo && analysis);

    if (video) {
      await cleanupRemoteSession(video.videoId);
    }

    setIsUploading(true);
    if (!preserveYoutubeAnalysis) {
      setAnalysis(null);
      setClips([]);
      setSelectedIds([]);
    }
    setExportJob(null);

    try {
      let uploaded: VideoMetadata;

      if (file.size <= CHUNK_SIZE_BYTES) {
        const formData = new FormData();
        formData.append('video', file);
        const res = await fetch('/api/videos/upload', {
          method: 'POST',
          body: formData,
        });
        uploaded = await parseJsonResponse<VideoMetadata>(res, 'Gagal mengunggah file podcast.');
        setUploadProgress(100);
      } else {
        const initRes = await fetch('/api/videos/upload-init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            originalName: file.name,
            mimeType: file.type,
            sizeBytes: file.size,
          }),
        });
        const { uploadId } = await parseJsonResponse<{ uploadId: string }>(
          initRes,
          'Gagal memulai sesi unggah file.'
        );

        let offset = 0;
        while (offset < file.size) {
          const end = Math.min(file.size, offset + CHUNK_SIZE_BYTES);
          const slice = file.slice(offset, end);
          const chunkRes = await fetch(`/api/videos/upload-chunk/${uploadId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: slice,
          });
          await parseJsonResponse<{ receivedBytes: number }>(
            chunkRes,
            'Gagal mengunggah potongan file.'
          );
          offset = end;
          setUploadProgress(Math.min(98, Math.round((offset / file.size) * 100)));
        }

        const completeRes = await fetch(`/api/videos/upload-complete/${uploadId}`, {
          method: 'POST',
        });
        uploaded = await parseJsonResponse<VideoMetadata>(
          completeRes,
          'Gagal memverifikasi metadata podcast.'
        );
        setUploadProgress(100);
      }

      setVideo(uploaded);
      setFramingMode('crop_9_16');

      if (preserveYoutubeAnalysis) {
        setClips((prev) =>
          prev.map((c) => {
            const clampedEnd = Math.min(uploaded.duration, Math.max(5, c.endTime));
            const clampedStart = Math.max(0, Math.min(clampedEnd - 5, c.startTime));
            return {
              ...c,
              startTime: Number(clampedStart.toFixed(1)),
              endTime: Number(clampedEnd.toFixed(1)),
            };
          })
        );
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal memproses file podcast.');
      setVideo(null);
    } finally {
      setIsUploading(false);
    }
  };

  const handleStartProcess = async () => {
    if (!video) return;
    setAnalysisError(null);
    setExportError(null);
    setYoutubeJobId(null);
    setIsAnalyzing(true);
    setAnalysisStatusText('Mengirim file ke layanan transkripsi & analisis AI...');

    try {
      const res = await fetch(`/api/videos/${video.videoId}/analyze`, {
        method: 'POST',
      });
      const initial = await parseJsonResponse<{
        status: 'analyzing' | 'done' | 'error';
        message?: string;
        result?: VideoAnalysisResult;
        error?: string;
      }>(res, 'Analisis podcast gagal dijalankan.');

      if (initial.status === 'done' && initial.result) {
        handleAnalysisReady(initial.result, autoMode, video);
      } else if (initial.status === 'error') {
        throw new Error(initial.error || 'Analisis podcast gagal dijalankan.');
      }
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Gagal menganalisis podcast.');
      setIsAnalyzing(false);
      setAnalysisStatusText('');
    }
  };

  const handleAnalyzeYouTubeUrl = async (sourceUrl = youtubeUrlInput) => {
    setAnalysisError(null);
    setUploadError(null);
    setExportError(null);
    setAnalysis(null);
    setClips([]);
    setSelectedIds([]);
    setExportJob(null);
    setYoutubeJobId(null);

    const parsed = parseYouTubeUrl(sourceUrl);
    if (!parsed.valid) {
      setAnalysisError(parsed.error);
      return;
    }

    if (video) {
      await cleanupRemoteSession(video.videoId);
      setVideo(null);
    }

    setYoutubeInfo({
      videoId: parsed.videoId,
      canonicalUrl: parsed.canonicalUrl,
      embedUrl: parsed.embedUrl,
      title: `Video YouTube (${parsed.videoId})`,
      authorName: 'YouTube',
      thumbnailUrl: `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`,
    });
    setIsUploading(false);
    setUploadProgress(0);
    setIsAnalyzing(true);
    setAnalysisStatusText('Menganalisis tautan dan transkrip yang tersedia secara resmi. Tidak mengunduh stream YouTube...');

    try {
      const res = await fetch('/api/youtube/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: parsed.canonicalUrl }),
      });
      const initial = await parseJsonResponse<{
        jobId: string;
        status: 'analyzing' | 'done' | 'error';
        message?: string;
        youtubeInfo?: YouTubeVideoInfo;
        result?: VideoAnalysisResult;
        error?: string;
      }>(res, 'Gagal memulai analisis tautan YouTube.');

      if (initial.youtubeInfo) setYoutubeInfo(initial.youtubeInfo);
      if (initial.status === 'done' && initial.result) {
        handleAnalysisReady(initial.result, false, null);
      } else if (initial.status === 'error') {
        throw new Error(initial.error || 'Analisis tautan YouTube gagal dijalankan.');
      } else {
        setYoutubeJobId(initial.jobId);
        setAnalysisStatusText(initial.message || 'AI sedang menganalisis tautan YouTube...');
      }
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Gagal menganalisis tautan YouTube.');
      setIsAnalyzing(false);
      setYoutubeJobId(null);
      setAnalysisStatusText('');
    }
  };

  const handleProcessSourceUrl = async () => {
    setUploadError(null);
    setAnalysisError(null);
    setSourceNotice(null);
    const rawUrl = sourceUrlInput.trim();
    if (!rawUrl) {
      setUploadError('Tempel tautan YouTube, TikTok, atau tautan file media terlebih dahulu.');
      return;
    }
    try {
      const response = await fetch('/api/sources/classify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: rawUrl }),
      });
      const classification = await parseJsonResponse<
        | { kind: 'platform-link'; platform: 'youtube' | 'tiktok'; canonicalUrl: string; message: string }
        | { kind: 'direct-media-link'; url: string }
        | { kind: 'unsupported-link'; message: string }
      >(response, 'Gagal mengenali tautan sumber.');
      if (classification.kind === 'unsupported-link') throw new Error(classification.message);
      if (classification.kind === 'direct-media-link') {
        await handleImportMediaUrl(classification.url, true);
        return;
      }
      if (classification.platform === 'youtube') {
        await handleAnalyzeYouTubeUrl(classification.canonicalUrl);
        return;
      }
      const shortHost = new URL(classification.canonicalUrl).hostname.toLowerCase();
      if (shortHost === 'vm.tiktok.com' || shortHost === 'vt.tiktok.com') {
        setSourceNotice('Tautan pendek TikTok dikenali, tetapi belum dapat diarahkan otomatis. Tempel tautan lengkap berbentuk tiktok.com/@akun/video/ID. Tautan ini belum menyediakan file video untuk diproses.');
        return;
      }
      const previewResponse = await fetch('/api/tiktok/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: classification.canonicalUrl }),
      });
      const preview = await parseJsonResponse<{ title: string; authorName: string; message: string }>(
        previewResponse,
        'Tautan TikTok dikenali, tetapi pratinjau tidak tersedia.'
      );
      setSourceNotice(`Pratinjau TikTok: “${preview.title}” — ${preview.authorName}. ${preview.message}`);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Gagal memproses tautan sumber.');
    }
  };

  const handleToggleSelect = (clipId: string) => {
    setSelectedIds((prev) =>
      prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId]
    );
  };

  const handleUpdateTimestamp = (
    clipId: string,
    field: 'startTime' | 'endTime',
    value: number
  ) => {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, [field]: value } : c))
    );
  };

  const handleExportClips = async () => {
    if (!video) return;
    const selectedClips = clips.filter((c) => selectedIds.includes(c.id));
    await triggerExportForClips(video, selectedClips, framingMode, subtitleOptions);
  };

  const effectiveDuration =
    video?.duration ??
    youtubeInfo?.estimatedDuration ??
    analysis?.estimatedDurationSeconds ??
    Math.max(60, ...clips.map((c) => c.endTime));

  // Compute unified process percentage and label
  let pipelineProgress = 0;
  let pipelineStageLabel = '';
  if (isUploading) {
    pipelineProgress = Math.max(5, Math.round(uploadProgress * 0.25));
    pipelineStageLabel = 'Tahap 1/3 · Menyiapkan file sumber yang diizinkan';
  } else if (isAnalyzing) {
    pipelineProgress = 45;
    pipelineStageLabel = 'Tahap 2/3 · Ekstraksi Audio, Transkrip & Analisis Momen AI';
  } else if (isExporting || exportJob?.status === 'processing') {
    const exp = exportJob?.overallProgress ?? 0;
    pipelineProgress = Math.min(99, 60 + Math.round(exp * 0.4));
    pipelineStageLabel = 'Tahap 3/3 · Memotong Video 9:16 & Subtitle Sinkron (FFmpeg)';
  } else if (exportJob?.status === 'completed') {
    pipelineProgress = 100;
    pipelineStageLabel = 'Selesai · Semua klip MP4 9:16 siap diputar dan diunduh';
  } else if (analysis) {
    pipelineProgress = video ? 60 : 50;
    pipelineStageLabel = video
      ? 'Analisis selesai · Kandidat klip siap dipasangkan dengan file asli'
      : 'Analisis YouTube selesai · Lampirkan file asli berizin untuk ekspor';
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0B132B]">
      <TopBar
        hasVideo={Boolean(video || youtubeInfo)}
        onSelectVideoClick={() => {
          setActiveTab('file');
          fileInputRef.current?.click();
        }}
        onResetSession={handleResetSession}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 sm:space-y-8">
        <VideoUploadSection
          fileInputRef={fileInputRef}
          activeTab={activeTab}
          sourceUrlInput={sourceUrlInput}
          sourceNotice={sourceNotice}
          onSourceUrlInputChange={(value) => { setSourceUrlInput(value); setSourceNotice(null); }}
          onProcessSourceUrl={handleProcessSourceUrl}
          onTabChange={(tab) => {
            setActiveTab(tab);
            setUploadError(null);
            setAnalysisError(null);
          }}
          capabilities={capabilities}
          video={video}
          youtubeInfo={youtubeInfo}
          youtubeUrlInput={youtubeUrlInput}
          onYouTubeUrlInputChange={setYoutubeUrlInput}
          onAnalyzeYouTubeUrl={handleAnalyzeYouTubeUrl}
          directMediaUrl={directMediaUrl}
          onDirectMediaUrlChange={setDirectMediaUrl}
          onImportMediaUrl={handleImportMediaUrl}
          autoMode={autoMode}
          onAutoModeChange={setAutoMode}
          isUploading={isUploading}
          uploadProgress={uploadProgress}
          uploadError={uploadError}
          isAnalyzing={isAnalyzing}
          isExporting={isExporting}
          pipelineProgress={pipelineProgress}
          pipelineStageLabel={pipelineStageLabel}
          analysisStatusText={analysisStatusText}
          analysisError={analysisError}
          hasAnalysis={Boolean(analysis)}
          onFileSelected={handleFileSelected}
          onStartProcess={handleStartProcess}
          onDeleteSession={handleResetSession}
        />

        {analysis && (video || youtubeInfo) && (
          <ClipCandidatesSection
            analysis={analysis}
            videoDuration={effectiveDuration}
            isLandscape={video ? video.isLandscape : true}
            isAudioOnly={Boolean(video?.isAudioOnly)}
            hasLocalFile={Boolean(video)}
            isUploadingFile={isUploading}
            clips={clips}
            selectedIds={selectedIds}
            framingMode={framingMode}
            subtitleOptions={subtitleOptions}
            isExporting={isExporting}
            exportError={exportError}
            ffmpegAvailable={Boolean(capabilities?.ffmpegAvailable)}
            onToggleSelect={handleToggleSelect}
            onUpdateTimestamp={handleUpdateTimestamp}
            onFramingModeChange={setFramingMode}
            onSubtitleOptionsChange={setSubtitleOptions}
            onAttachFileForExport={() => fileInputRef.current?.click()}
            onExportClips={handleExportClips}
          />
        )}

        <ExportResultsSection job={exportJob} />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>AI Podcast Clipper · File sementara otomatis terhapus setelah 2 jam</span>
          <span>Gunakan hanya materi podcast yang Anda miliki hak atau izin pengolahannya</span>
        </div>
      </footer>
    </div>
  );
}
