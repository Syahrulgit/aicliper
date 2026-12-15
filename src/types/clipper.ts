export type FramingMode = 'crop_9_16' | 'fit_blur';

export type SubtitlePosition = 'bottom' | 'middle' | 'top';
export type SubtitleSize = 'small' | 'medium' | 'large';

export interface SubtitleOptions {
  position: SubtitlePosition;
  size: SubtitleSize;
}

export interface SubtitleCue {
  startTime: number; // seconds relative to original video
  endTime: number;   // seconds relative to original video
  text: string;
}

export interface VideoMetadata {
  videoId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  isAudioOnly?: boolean;
  codec: string;
  streamUrl: string;
  isLandscape: boolean;
}

export interface ClipCandidate {
  id: string;
  title: string;
  startTime: number;
  endTime: number;
  hook: string;
  summary: string;
  reason: string;
  score: number;
  category?: string;
  caption?: string;
  hashtags?: string[];
  transcript: string;
  subjectCenterX: number; // 0..1 normalized horizontal focal point
  subtitles: SubtitleCue[];
}

export interface YouTubeVideoInfo {
  videoId: string;
  canonicalUrl: string;
  embedUrl: string;
  title: string;
  authorName: string;
  thumbnailUrl: string;
  estimatedDuration?: number;
}

export interface VideoAnalysisResult {
  topic: string;
  speakers: string;
  detectedLanguage: string;
  overallSummary: string;
  framingNote: string;
  estimatedDurationSeconds?: number;
  clips: ClipCandidate[];
}

export type ClipJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export interface ExportedClipItem {
  clipId: string;
  candidateId: string;
  title: string;
  startTime: number;
  endTime: number;
  duration: number;
  score?: number;
  caption?: string;
  hashtags?: string[];
  width: number;
  height: number;
  fileSizeBytes: number;
  framingMode: FramingMode;
  status: ClipJobStatus;
  progress: number;
  stageLabel: string;
  error?: string;
  streamUrl?: string;
  downloadUrl?: string;
}

export interface ExportJobState {
  jobId: string;
  videoId: string;
  status: 'processing' | 'completed' | 'failed';
  overallProgress: number;
  items: ExportedClipItem[];
  createdAt: number;
}

export interface RuntimeCapabilities {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  ffmpegVersion: string;
  youtubeDownloaderAvailable: boolean;
  geminiConfigured: boolean;
  maxUploadBytes: number;
  maxDurationSeconds: number;
  minDurationSeconds: number;
}
