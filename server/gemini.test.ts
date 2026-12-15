import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeAnalysisOutput } from './gemini.ts';

test('sanitizeAnalysisOutput removes near-duplicate overlapping clips and clamps bounds', () => {
  const result = sanitizeAnalysisOutput(
    {
      topic: 'Produktivitas Kerja',
      speakers: '1 Narasumber',
      detectedLanguage: 'Bahasa Indonesia',
      overallSummary: 'Ringkasan video',
      clips: [
        {
          title: 'Hook Pertama',
          startTime: 5,
          endTime: 35,
          hook: 'Jangan lakukan ini di pagi hari',
          summary: 'Membahas kebiasaan pagi',
          reason: 'Hook kuat dan langsung ke inti',
          score: 92,
          category: 'Hook Kuat',
          caption: 'Ini kebiasaan pagi yang sering bikin energi habis.',
          hashtags: ['#podcastindonesia', 'produktivitas', '#shorts'],
          transcript: 'Jangan lakukan ini di pagi hari karena menguras fokus.',
          subtitles: [{ startTime: 5, endTime: 9, text: 'Jangan lakukan ini di pagi hari' }],
        },
        {
          title: 'Duplikat Hook Pertama',
          startTime: 7,
          endTime: 34,
          hook: 'Overlap besar',
          summary: 'Sama',
          reason: 'Overlap',
          score: 88,
          transcript: 'Sama',
          subtitles: [],
        },
        {
          title: 'Cerita Penutup',
          startTime: 40,
          endTime: 75,
          hook: 'Dulu saya pernah gagal total',
          summary: 'Kisah nyata',
          reason: 'Emosional dan relevan',
          score: 0.89,
          transcript: 'Dulu saya pernah gagal total sebelum menemukan metode ini.',
          subtitles: [{ startTime: 0, endTime: 4, text: 'Dulu saya pernah gagal total' }],
        },
      ],
    },
    90,
    true
  );

  assert.equal(result.clips.length, 2);
  assert.equal(result.clips[0].title, 'Hook Pertama');
  assert.equal(result.clips[0].category, 'Hook Kuat');
  assert.equal(result.clips[0].caption, 'Ini kebiasaan pagi yang sering bikin energi habis.');
  assert.deepEqual(result.clips[0].hashtags, ['#podcastindonesia', '#produktivitas', '#shorts']);
  assert.equal(result.clips[1].title, 'Cerita Penutup');
  assert.equal(result.clips[1].score, 89);
  // Relative subtitle timestamp 0..4 inside clip starting at 40s should shift to 40..44s
  assert.equal(result.clips[1].subtitles[0].startTime, 40);
  assert.equal(result.clips[1].subtitles[0].endTime, 44);
  assert.ok(result.framingNote.length > 0);
});
