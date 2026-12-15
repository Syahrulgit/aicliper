import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySourceUrl } from './sourceProviders.ts';

test('classifies canonical YouTube URLs without treating them as direct media', () => {
  const result = classifySourceUrl('https://youtu.be/2qPC4eQLMF8');
  assert.equal(result.kind, 'platform-link');
  if (result.kind !== 'platform-link') return;
  assert.equal(result.platform, 'youtube');
  assert.equal(result.canonicalUrl, 'https://www.youtube.com/watch?v=2qPC4eQLMF8');
  assert.equal(result.acquisition, 'authorized-media-required');
});

test('classifies TikTok public video URLs as platform links', () => {
  const result = classifySourceUrl('https://www.tiktok.com/@creator/video/1234567890123456789');
  assert.equal(result.kind, 'platform-link');
  if (result.kind !== 'platform-link') return;
  assert.equal(result.platform, 'tiktok');
  assert.equal(result.acquisition, 'authorized-media-required');
});

test('recognizes direct media URLs from supported storage hosts', () => {
  const result = classifySourceUrl('https://storage.googleapis.com/bucket/source.mp4');
  assert.equal(result.kind, 'direct-media-link');
});

test('rejects deceptive platform subdomains and non-HTTPS URLs', () => {
  assert.equal(classifySourceUrl('https://youtube.com.example.org/video').kind, 'unsupported-link');
  assert.equal(classifySourceUrl('http://storage.googleapis.com/bucket/source.mp4').kind, 'unsupported-link');
  assert.equal(classifySourceUrl('https://user:pass@storage.googleapis.com/source.mp4').kind, 'unsupported-link');
});

test('rejects malformed and empty inputs', () => {
  assert.equal(classifySourceUrl('').kind, 'unsupported-link');
  assert.equal(classifySourceUrl('not a url').kind, 'unsupported-link');
});
