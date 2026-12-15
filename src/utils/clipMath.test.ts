import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTimestamp,
  parseTimestampInput,
  formatFileSize,
  validateVideoFileSelection,
  validateVideoDuration,
  validateClipTimestamps,
  computeVerticalCropGeometry,
  buildRelativeSubtitleCues,
} from './clipMath';

test('formatTimestamp formats mm:ss and hh:mm:ss cleanly', () => {
  assert.equal(formatTimestamp(0), '00:00');
  assert.equal(formatTimestamp(65), '01:05');
  assert.equal(formatTimestamp(3661), '01:01:01');
});

test('parseTimestampInput handles mm:ss, hh:mm:ss, seconds, and invalid inputs', () => {
  assert.equal(parseTimestampInput('01:30'), 90);
  assert.equal(parseTimestampInput('01:02:03'), 3723);
  assert.equal(parseTimestampInput('45.5'), 45.5);
  assert.equal(parseTimestampInput('01:75'), null);
  assert.equal(parseTimestampInput('abc'), null);
});

test('formatFileSize formats bytes, KB, MB, and GB', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2 KB');
  assert.equal(formatFileSize(5 * 1024 * 1024), '5.0 MB');
  assert.equal(formatFileSize(2 * 1024 * 1024 * 1024), '2.0 GB');
});

test('validateVideoFileSelection accepts MP4/MOV/MP3/M4A/WAV and enforces 2 GB limit', () => {
  assert.equal(
    validateVideoFileSelection({ name: 'podcast.mp4', type: 'video/mp4', size: 10_000_000 }),
    null
  );
  assert.equal(
    validateVideoFileSelection({ name: 'interview.MOV', type: 'video/quicktime', size: 300 * 1024 * 1024 }),
    null
  );
  assert.equal(
    validateVideoFileSelection({ name: 'episode.mp3', type: 'audio/mpeg', size: 25 * 1024 * 1024 }),
    null
  );
  assert.equal(
    validateVideoFileSelection({ name: 'episode.m4a', type: 'audio/mp4', size: 25 * 1024 * 1024 }),
    null
  );
  assert.equal(
    validateVideoFileSelection({ name: 'episode.wav', type: 'audio/wav', size: 50 * 1024 * 1024 }),
    null
  );
  assert.ok(
    validateVideoFileSelection({ name: 'clip.avi', type: 'video/x-msvideo', size: 10_000_000 })
  );
  assert.ok(
    validateVideoFileSelection({ name: 'huge.mp4', type: 'video/mp4', size: 2.1 * 1024 * 1024 * 1024 })
  );
});

test('validateVideoDuration enforces 5s minimum and 60-minute maximum', () => {
  assert.equal(validateVideoDuration(2700), null); // 45 minutes
  assert.equal(validateVideoDuration(3600), null); // 60 minutes
  assert.ok(validateVideoDuration(3));
  assert.ok(validateVideoDuration(3700));
});

test('validateClipTimestamps verifies boundaries and duration range', () => {
  assert.deepEqual(validateClipTimestamps(10, 45, 120), { valid: true, duration: 35 });
  assert.equal(validateClipTimestamps(10, 12, 120).valid, false); // too short (<5s)
  assert.equal(validateClipTimestamps(50, 40, 120).valid, false); // end <= start
  assert.equal(validateClipTimestamps(10, 130, 120).valid, false); // exceeds video duration
});

test('computeVerticalCropGeometry computes even 9:16 crop centered around focus', () => {
  const geom = computeVerticalCropGeometry(1920, 1080, 0.5);
  assert.equal(geom.cropH, 1080);
  assert.equal(geom.cropW % 2, 0);
  assert.equal(geom.cropW, 608);
  assert.equal(geom.cropX, 656);
  assert.equal(geom.needsHorizontalTrim, true);
  assert.equal(geom.targetWidth, 1080);
  assert.equal(geom.targetHeight, 1920);
});

test('buildRelativeSubtitleCues shifts cues relative to clip start and falls back to transcript', () => {
  const cues = buildRelativeSubtitleCues(
    [
      { startTime: 8, endTime: 11, text: 'Sebelum klip' },
      { startTime: 10, endTime: 14, text: 'Kalimat pembuka' },
      { startTime: 14.5, endTime: 18, text: 'Poin utama video' },
    ],
    10,
    25,
    ''
  );
  assert.equal(cues.length, 3);
  assert.equal(cues[0].startTime, 0);
  assert.equal(cues[0].endTime, 1);
  assert.equal(cues[1].startTime, 0);
  assert.equal(cues[2].startTime, 4.5);

  const fallback = buildRelativeSubtitleCues(
    [],
    10,
    22,
    'Satu dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas dua belas'
  );
  assert.equal(fallback.length, 3);
  assert.equal(fallback[0].startTime, 0);
  assert.equal(fallback[2].endTime, 12);
});
