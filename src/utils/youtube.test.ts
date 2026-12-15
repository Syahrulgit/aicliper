import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeUrl } from './youtube.ts';

test('parseYouTubeUrl parses standard watch, youtu.be, shorts, and live URLs', () => {
  const watch = parseYouTubeUrl('https://www.youtube.com/watch?v=jNQXAC9IVRw&t=5s');
  assert.equal(watch.valid, true);
  if (watch.valid) {
    assert.equal(watch.videoId, 'jNQXAC9IVRw');
    assert.equal(watch.canonicalUrl, 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
    assert.equal(watch.embedUrl, 'https://www.youtube.com/embed/jNQXAC9IVRw');
  }

  const shortLink = parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?si=abc');
  assert.equal(shortLink.valid, true);
  if (shortLink.valid) {
    assert.equal(shortLink.videoId, 'dQw4w9WgXcQ');
  }

  const shorts = parseYouTubeUrl('youtube.com/shorts/aqz-KE-bpKQ');
  assert.equal(shorts.valid, true);
  if (shorts.valid) {
    assert.equal(shorts.videoId, 'aqz-KE-bpKQ');
  }

  const live = parseYouTubeUrl('https://m.youtube.com/live/5qap5aO4i9A');
  assert.equal(live.valid, true);
  if (live.valid) {
    assert.equal(live.videoId, '5qap5aO4i9A');
  }
});

test('parseYouTubeUrl rejects non-YouTube domains and malformed IDs', () => {
  const empty = parseYouTubeUrl('   ');
  assert.equal(empty.valid, false);

  const tiktok = parseYouTubeUrl('https://www.tiktok.com/@user/video/12345');
  assert.equal(tiktok.valid, false);

  const badId = parseYouTubeUrl('https://www.youtube.com/watch?v=too_short');
  assert.equal(badId.valid, false);
});
