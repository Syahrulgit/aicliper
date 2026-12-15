import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type { ClipCandidate, SubtitleCue, VideoAnalysisResult } from '../src/types/clipper.ts';
import { formatTimestamp } from '../src/utils/clipMath.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi di Secrets server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RawGeminiClip {
  title?: string;
  startTime?: number;
  endTime?: number;
  hook?: string;
  summary?: string;
  reason?: string;
  score?: number;
  category?: string;
  caption?: string;
  hashtags?: string[];
  transcript?: string;
  subjectCenterX?: number;
  subtitles?: Array<{
    startTime?: number;
    endTime?: number;
    text?: string;
  }>;
}

interface RawGeminiAnalysis {
  topic?: string;
  speakers?: string;
  detectedLanguage?: string;
  overallSummary?: string;
  framingNote?: string;
  estimatedDurationSeconds?: number;
  clips?: RawGeminiClip[];
}

export function sanitizeAnalysisOutput(
  raw: RawGeminiAnalysis,
  videoDuration: number,
  isLandscape: boolean
): VideoAnalysisResult {
  const clipsInput = Array.isArray(raw.clips) ? raw.clips : [];
  const minDur = videoDuration >= 60 ? 18 : Math.max(5, Math.floor(videoDuration * 0.25));
  const maxDur = 90;

  const normalized: ClipCandidate[] = [];

  for (let i = 0; i < clipsInput.length; i += 1) {
    const item = clipsInput[i];
    let start = Number(item.startTime ?? 0);
    let end = Number(item.endTime ?? 0);

    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    start = Math.max(0, Math.min(videoDuration - minDur, start));
    end = Math.min(videoDuration, Math.max(start + minDur, end));

    if (end - start > maxDur) {
      end = Math.min(videoDuration, start + maxDur);
    }
    if (end - start < 4.5) continue;

    // Prevent near-duplicate overlapping clips (>65% overlap with already accepted clips)
    const isDuplicate = normalized.some((existing) => {
      const overlapStart = Math.max(existing.startTime, start);
      const overlapEnd = Math.min(existing.endTime, end);
      const overlap = Math.max(0, overlapEnd - overlapStart);
      const shorter = Math.min(existing.endTime - existing.startTime, end - start);
      return shorter > 0 && overlap / shorter > 0.65;
    });
    if (isDuplicate) continue;

    const rawSubs = Array.isArray(item.subtitles) ? item.subtitles : [];
    const validSubs = rawSubs
      .map((s) => ({
        startTime: Number(s.startTime ?? 0),
        endTime: Number(s.endTime ?? 0),
        text: String(s.text ?? '').trim(),
      }))
      .filter(
        (s) =>
          s.text.length > 0 &&
          Number.isFinite(s.startTime) &&
          Number.isFinite(s.endTime) &&
          s.endTime > s.startTime
      );

    const clipDur = end - start;
    const looksRelative =
      validSubs.length > 0 &&
      start > 1 &&
      validSubs.every((s) => s.endTime <= clipDur + 1.5) &&
      validSubs.some((s) => s.startTime < start - 0.5);

    const subtitles: SubtitleCue[] = validSubs.map((s) => ({
      startTime: Number((looksRelative ? start + s.startTime : s.startTime).toFixed(2)),
      endTime: Number((looksRelative ? start + s.endTime : s.endTime).toFixed(2)),
      text: s.text,
    }));

    const rawScore = Number(item.score ?? 75);
    const scaledScore = Number.isFinite(rawScore)
      ? rawScore > 0 && rawScore <= 1
        ? rawScore * 100
        : rawScore
      : 75;
    const scoreNum = Math.round(Math.min(100, Math.max(1, scaledScore)));
    const centerX = Number(item.subjectCenterX ?? 0.5);

    const rawHashtags = Array.isArray(item.hashtags) ? item.hashtags : [];
    const hashtags = rawHashtags
      .map((tag) => String(tag || '').trim())
      .filter(Boolean)
      .map((tag) => (tag.startsWith('#') ? tag : `#${tag.replace(/\s+/g, '')}`))
      .slice(0, 6);

    normalized.push({
      id: `clip-${i + 1}-${Math.round(start)}`,
      title: (item.title || `Klip Momen ${normalized.length + 1}`).trim(),
      startTime: Number(start.toFixed(1)),
      endTime: Number(end.toFixed(1)),
      hook: (item.hook || '').trim(),
      summary: (item.summary || '').trim(),
      reason: (item.reason || '').trim(),
      score: scoreNum,
      category: (item.category || '').trim() || undefined,
      caption: (item.caption || '').trim() || undefined,
      hashtags: hashtags.length > 0 ? hashtags : undefined,
      transcript: (item.transcript || '').trim(),
      subjectCenterX: Number.isFinite(centerX) ? Math.min(0.85, Math.max(0.15, centerX)) : 0.5,
      subtitles,
    });
  }

  normalized.sort((a, b) => b.score - a.score);

  const defaultFramingNote = isLandscape
    ? 'Video sumber berbentuk horizontal (landscape). Mode Crop 9:16 memfokuskan area pembicara utama, namun dapat memangkas tepi kiri/kanan. Gunakan Bingkai Aman (Blur) jika terdapat beberapa pembicara atau visual penting di sisi layar.'
    : 'Video sumber sudah mendukung rasio vertikal/mendekati potret sehingga pemotongan ke 9:16 relatif aman.';

  const estimatedDuration = Number(raw.estimatedDurationSeconds ?? 0);

  return {
    topic: (raw.topic || 'Topik Video').trim(),
    speakers: (raw.speakers || 'Pembicara tidak teridentifikasi').trim(),
    detectedLanguage: (raw.detectedLanguage || 'Bahasa Indonesia').trim(),
    overallSummary: (raw.overallSummary || '').trim(),
    framingNote: (raw.framingNote || defaultFramingNote).trim(),
    estimatedDurationSeconds:
      Number.isFinite(estimatedDuration) && estimatedDuration > 0
        ? Number(estimatedDuration.toFixed(1))
        : Number(videoDuration.toFixed(1)),
    clips: normalized,
  };
}

export async function analyzeVideoWithGemini(params: {
  filePath: string;
  mimeType: string;
  duration: number;
  isLandscape: boolean;
  onStatus?: (message: string) => void;
}): Promise<VideoAnalysisResult> {
  const { filePath, mimeType, duration, isLandscape, onStatus } = params;
  const ai = getGeminiClient();

  onStatus?.('Mengunggah video ke layanan analisis AI...');
  const uploadResult = await ai.files.upload({
    file: filePath,
    config: {
      mimeType: mimeType || 'video/mp4',
    },
  });

  if (!uploadResult.name || !uploadResult.uri) {
    throw new Error('Gagal mengunggah file video ke layanan analisis AI.');
  }

  try {
    onStatus?.('Memproses frame video dan audio...');
    let fileState = uploadResult.state;
    let fileUri = uploadResult.uri;
    let attempts = 0;

    while (fileState === 'PROCESSING' && attempts < 180) {
      await sleep(2000);
      attempts += 1;
      const checked = await ai.files.get({ name: uploadResult.name });
      fileState = checked.state;
      if (checked.uri) {
        fileUri = checked.uri;
      }
      if (fileState === 'FAILED') {
        throw new Error('Pemrosesan file video oleh AI gagal.');
      }
    }

    if (fileState !== 'ACTIVE') {
      throw new Error('Waktu tunggu pemrosesan video oleh AI habis. Silakan coba lagi.');
    }

    onStatus?.('Menganalisis topik, pembicara, dan kandidat klip terbaik...');

    const targetDurationGuidance =
      duration >= 90
        ? 'Setiap klip idealnya berdurasi 20–90 detik dan menyelesaikan satu ide utuh tanpa memotong kalimat penting.'
        : duration >= 40
          ? 'Setiap klip berdurasi 12–45 detik dan harus benar-benar berbeda momennya satu sama lain.'
          : `Durasi video total hanya ${duration.toFixed(1)} detik. Pilih 1 sampai 3 segmen paling jelas berdurasi minimal 5 detik tanpa duplikasi.`;

    const minClipsTarget = duration >= 600 ? 5 : duration >= 60 ? 3 : duration >= 20 ? 2 : 1;
    const maxClipsTarget = duration >= 600 ? 10 : 5;

    const prompt = `
Anda adalah produser konten podcast profesional, AI engineer, dan editor video pendek (YouTube Shorts, TikTok, Instagram Reels). Analisis konten podcast terlampir secara menyeluruh (durasi total: ${duration.toFixed(1)} detik / ${formatTimestamp(duration)}).

Tugas Anda:
1. Periksa ucapan/audio dan visual pembicara (jika ada) secara bersamaan.
2. Pahami topik utama, siapa pembicaranya, alur diskusi, dan konteks lengkap.
3. Temukan minimal ${minClipsTarget} kandidat klip terbaik (maksimal ${maxClipsTarget} kandidat, sesuaikan dengan kualitas materi) yang benar-benar BERBEDA momennya satu sama lain (jangan menghasilkan klip dari topik/momen yang berulang atau terpotong di tengah kalimat).
4. Identifikasi dan prioritaskan momen podcast dengan:
   - Pernyataan mengejutkan atau hook pembuka kuat
   - Cerita menarik atau pengalaman pribadi yang menyentuh
   - Pendapat kontroversial, konflik, atau perdebatan sehat
   - Momen lucu / humor
   - Informasi edukatif dan insight bernilai tinggi
   - Tanya-jawab atau pernyataan yang memancing rasa penasaran
5. Pastikan setiap kandidat klip mandiri, jelas konteksnya tanpa harus menonton podcast lengkap, serta punya pembukaan kuat dan penutup memuaskan.
6. ${targetDurationGuidance}
7. Untuk setiap klip, sertakan:
   - title: Judul klip menarik (bahasa Indonesia)
   - startTime dan endTime dalam detik (angka desimal akurat dari 0 sampai ${duration.toFixed(1)})
   - hook: Kalimat hook pembuka dari ucapan awal klip (sesuai isi asli, jangan mengarang kutipan)
   - summary: Ringkasan isi klip (bahasa Indonesia)
   - reason: Alasan spesifik pemilihan berdasarkan kekuatan hook, kejelasan konteks, nilai informasi, daya tarik emosional, dan retensi perhatian
   - score: Skor potensi engagement 0–100
   - category: Kategori momen (misalnya "Hook Kuat", "Edukasi", "Debat", "Cerita", "Humor", atau "Emosional")
   - caption: Rekomendasi caption siap unggah untuk Shorts/TikTok/Reels dalam bahasa Indonesia
   - hashtags: Array 3–5 rekomendasi hashtag relevan (contoh: ["#PodcastIndonesia", "#Mindset"])
   - transcript: Transkrip lengkap ucapan di rentang timestamp tersebut, MENGIKUTI BAHASA ASLI YANG DIUCAPKAN
   - subjectCenterX: Angka 0.15–0.85 posisi horizontal pembicara yang sedang berbicara agar framing 9:16 aman (0.5 jika tengah atau audio saja)
   - subtitles: Daftar segmen subtitle sinkron dalam rentang startTime–endTime klip, timestamp ABSOLUT terhadap video asli, teks mengikuti BAHASA ASLI yang diucapkan (3–7 kata per segmen agar mudah dibaca di layar HP).

Jangan membuat timestamp atau kutipan yang tidak terdapat dalam sumber podcast. Pastikan semua timestamp berada di antara 0 sampai ${duration.toFixed(1)} detik.
`.trim();

    const requestConfig = buildClipAnalysisSchema();

    const contents = [
      {
        role: 'user',
        parts: [
          {
            fileData: {
              fileUri,
              mimeType: uploadResult.mimeType || mimeType || 'video/mp4',
            },
          },
          { text: prompt },
        ],
      },
    ];

    const attemptsPlan: Array<{ model: string; useThinking: boolean; waitMs: number }> = [
      { model: 'gemini-4-hydrogen', useThinking: true, waitMs: 0 },
      { model: 'gemini-3.5-flash-lite', useThinking: false, waitMs: 800 },
      { model: 'gemini-3.5-flash-lite', useThinking: false, waitMs: 2500 },
    ];

    let responseText = '';
    let lastError: unknown = null;

    for (let i = 0; i < attemptsPlan.length; i += 1) {
      const plan = attemptsPlan[i];
      if (plan.waitMs > 0) {
        onStatus?.(`Server AI sedang sibuk, mencoba ulang analisis (${i + 1}/${attemptsPlan.length})...`);
        await sleep(plan.waitMs);
      }

      try {
        const response = await ai.models.generateContent({
          model: plan.model,
          contents,
          config: plan.useThinking
            ? { ...requestConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : requestConfig,
        });
        responseText = (response.text ?? '{}').trim();
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient = /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(msg);
        if (!isTransient) {
          throw new Error(formatGeminiErrorMessage(err));
        }
      }
    }

    if (lastError) {
      throw new Error(formatGeminiErrorMessage(lastError));
    }

    const cleanedJson = responseText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleanedJson || '{}') as RawGeminiAnalysis;
    const sanitized = sanitizeAnalysisOutput(parsed, duration, isLandscape);

    if (sanitized.clips.length === 0) {
      throw new Error('AI tidak menemukan segmen video yang memenuhi kriteria klip. Pastikan video memiliki konten audio/visual yang jelas.');
    }

    return sanitized;
  } finally {
    await ai.files.delete({ name: uploadResult.name }).catch(() => {});
  }
}

function buildClipAnalysisSchema() {
  return {
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING, description: 'Topik utama video dalam bahasa Indonesia.' },
        speakers: { type: Type.STRING, description: 'Deskripsi singkat pembicara dalam video.' },
        detectedLanguage: { type: Type.STRING, description: 'Bahasa utama yang diucapkan dalam video.' },
        overallSummary: { type: Type.STRING, description: 'Ringkasan konteks alur video secara singkat.' },
        framingNote: { type: Type.STRING, description: 'Catatan risiko pemotongan wajah/objek jika diubah ke rasio 9:16.' },
        estimatedDurationSeconds: {
          type: Type.NUMBER,
          description: 'Perkiraan durasi total video dalam detik.',
        },
        clips: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              startTime: { type: Type.NUMBER },
              endTime: { type: Type.NUMBER },
              hook: { type: Type.STRING },
              summary: { type: Type.STRING },
              reason: { type: Type.STRING },
              score: { type: Type.NUMBER },
              category: { type: Type.STRING },
              caption: { type: Type.STRING },
              hashtags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              transcript: { type: Type.STRING },
              subjectCenterX: { type: Type.NUMBER },
              subtitles: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    startTime: { type: Type.NUMBER },
                    endTime: { type: Type.NUMBER },
                    text: { type: Type.STRING },
                  },
                  required: ['startTime', 'endTime', 'text'],
                },
              },
            },
            required: [
              'title',
              'startTime',
              'endTime',
              'hook',
              'summary',
              'reason',
              'score',
              'caption',
              'hashtags',
              'transcript',
              'subtitles',
            ],
          },
        },
      },
      required: ['topic', 'speakers', 'detectedLanguage', 'overallSummary', 'clips'],
    },
  };
}

async function generateWithRetry(
  ai: GoogleGenAI,
  contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>,
  onStatus?: (message: string) => void
): Promise<RawGeminiAnalysis> {
  const requestConfig = buildClipAnalysisSchema();
  const attemptsPlan: Array<{ model: string; useThinking: boolean; waitMs: number }> = [
    { model: 'gemini-4-hydrogen', useThinking: true, waitMs: 0 },
    { model: 'gemini-3.5-flash-lite', useThinking: false, waitMs: 800 },
    { model: 'gemini-3.5-flash-lite', useThinking: false, waitMs: 2500 },
  ];

  let responseText = '';
  let lastError: unknown = null;

  for (let i = 0; i < attemptsPlan.length; i += 1) {
    const plan = attemptsPlan[i];
    if (plan.waitMs > 0) {
      onStatus?.(`Server AI sedang sibuk, mencoba ulang analisis (${i + 1}/${attemptsPlan.length})...`);
      await sleep(plan.waitMs);
    }

    try {
      const response = await ai.models.generateContent({
        model: plan.model,
        contents,
        config: plan.useThinking
          ? { ...requestConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : requestConfig,
      });
      responseText = (response.text ?? '{}').trim();
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(msg);
      if (!isTransient) {
        throw new Error(formatGeminiErrorMessage(err));
      }
    }
  }

  if (lastError) {
    throw new Error(formatGeminiErrorMessage(lastError));
  }

  const cleanedJson = responseText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleanedJson || '{}') as RawGeminiAnalysis;
}

export async function analyzeYouTubeUrlWithGemini(params: {
  canonicalUrl: string;
  videoTitle?: string;
  onStatus?: (message: string) => void;
}): Promise<VideoAnalysisResult> {
  const { canonicalUrl, videoTitle, onStatus } = params;
  const ai = getGeminiClient();

  onStatus?.('Menganalisis video & audio YouTube langsung melalui layanan AI...');

  const prompt = `
Anda adalah editor video dan produser konten profesional. Analisis video YouTube terlampir${videoTitle ? ` ("${videoTitle}")` : ''} secara menyeluruh (visual video dan ucapan/audio).

Tugas Anda:
1. Periksa visual video dan audio/ucapan secara bersamaan.
2. Pahami topik utama, siapa pembicaranya, alur percakapan, dan konteks penuh.
3. Perkirakan total durasi video dalam detik (estimatedDurationSeconds).
4. Temukan minimal 3 kandidat klip terbaik (maksimal 5 kandidat, atau 1–2 jika video berdurasi pendek < 45 detik) yang benar-benar BERBEDA momennya satu sama lain (jangan menghasilkan klip dari momen yang sama/tumpang tindih).
5. Prioritaskan momen dengan:
   - Hook pembuka yang kuat
   - Pernyataan mengejutkan atau berlawanan dengan anggapan umum
   - Cerita menarik
   - Konflik/perbedaan pendapat yang sehat
   - Humor atau momen ekspresif
   - Wawasan/informasi praktis yang sangat bermanfaat
   - Kalimat yang memancing rasa ingin tahu
6. Pastikan setiap kandidat klip memiliki konteks yang utuh dan durasi ideal 20–90 detik (menyesuaikan durasi video jika video singkat).
7. Untuk setiap klip, sertakan:
   - Judul menarik (bahasa Indonesia)
   - startTime dan endTime dalam detik (angka desimal akurat)
   - hook (kalimat pembuka/hook dari ucapan di awal klip)
   - summary (ringkasan isi klip dalam bahasa Indonesia)
   - reason (alasan spesifik mengapa momen ini dipilih berdasarkan kekuatan hook, kejelasan pesan, konteks, dan daya tahan perhatian)
   - score (skor potensi engagement 0–100)
   - category (kategori momen: Hook Kuat, Edukasi, Debat, Cerita, Humor, atau Emosional)
   - caption (rekomendasi caption siap unggah dalam bahasa Indonesia)
   - hashtags (3–5 rekomendasi hashtag relevan)
   - transcript (transkrip lengkap ucapan di dalam rentang timestamp tersebut, MENGIKUTI BAHASA ASLI YANG DIUCAPKAN di video)
   - subjectCenterX (angka 0.15–0.85 posisi horizontal rata-rata pembicara/objek utama pada frame agar aman untuk crop vertikal 9:16; 0.5 jika di tengah)
   - subtitles (daftar segmen subtitle sinkron dalam rentang startTime–endTime klip, menggunakan timestamp ABSOLUT terhadap video asli, teks mengikuti BAHASA ASLI yang diucapkan, potongan frasa pendek 3–7 kata per segmen agar mudah dibaca di layar HP).

Jangan membuat timestamp atau kutipan yang tidak terdapat dalam video.
`.trim();

  const parsed = await generateWithRetry(
    ai,
    [
      {
        role: 'user',
        parts: [
          {
            fileData: {
              fileUri: canonicalUrl,
            },
          },
          { text: prompt },
        ],
      },
    ],
    onStatus
  );

  const maxClipEnd = Array.isArray(parsed.clips)
    ? Math.max(15, ...parsed.clips.map((c) => Number(c.endTime || 0)))
    : 60;
  const estDuration =
    Number.isFinite(Number(parsed.estimatedDurationSeconds)) &&
    Number(parsed.estimatedDurationSeconds) >= maxClipEnd
      ? Number(parsed.estimatedDurationSeconds)
      : maxClipEnd;

  const sanitized = sanitizeAnalysisOutput(parsed, estDuration, true);
  if (sanitized.clips.length === 0) {
    throw new Error('AI tidak menemukan segmen video yang memenuhi kriteria klip dari tautan YouTube tersebut.');
  }
  return sanitized;
}

function formatGeminiErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(raw)) {
    return 'Layanan analisis AI sedang mengalami antrean trafik tinggi (503). Silakan klik Analisis ulang beberapa saat lagi.';
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return 'Kuota permintaan AI sementara tercapai (429). Silakan tunggu sebentar atau periksa pengaturan Secrets API key Anda.';
  }
  if (/403|400|PERMISSION_DENIED|API_KEY_INVALID/i.test(raw)) {
    if (/youtube|video|url|access|private/i.test(raw)) {
      return 'Video YouTube tidak dapat diakses oleh AI (mungkin bersifat privat, dibatasi wilayah, atau dihapus).';
    }
    return 'API key AI tidak valid atau belum memiliki izin. Periksa panel Settings > Secrets.';
  }
  if (/FAILED_PRECONDITION|NOT_FOUND|youtube|private|unavailable/i.test(raw)) {
    return 'Video YouTube tidak tersedia atau bersifat privat sehingga tidak dapat dianalisis.';
  }
  return `Analisis AI gagal: ${raw.slice(0, 220)}`;
}
