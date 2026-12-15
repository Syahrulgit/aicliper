import test from 'node:test';
import assert from 'node:assert/strict';
import { generateAssContent, wrapSubtitleLines } from './subtitles.ts';

test('wrapSubtitleLines wraps long Indonesian phrases cleanly for 9:16 frame', () => {
  const wrapped = wrapSubtitleLines(
    'Ini adalah strategi terbaik untuk menjaga perhatian penonton di tiga detik pertama',
    26
  );
  const lines = wrapped.split('\\N');
  assert.ok(lines.length >= 3);
  for (const line of lines) {
    assert.ok(line.length <= 28);
  }
});

test('generateAssContent outputs valid PlayRes 1080x1920 ASS script with position and size', () => {
  const ass = generateAssContent(
    [
      { startTime: 0, endTime: 2.5, text: 'Halo semuanya!' },
      { startTime: 2.5, endTime: 5.75, text: 'Mari kita bahas topik penting hari ini.' },
    ],
    { position: 'top', size: 'large' }
  );

  assert.ok(ass.includes('PlayResX: 1080'));
  assert.ok(ass.includes('PlayResY: 1920'));
  assert.ok(ass.includes('Style: Default,Noto Sans,74,'));
  assert.ok(ass.includes(',8,70,70,200,1'));
  assert.ok(ass.includes('Dialogue: 0,0:00:00.00,0:00:02.50,Default,,0,0,0,,Halo semuanya!'));
});
