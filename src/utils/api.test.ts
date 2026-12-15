import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJsonResponse } from './api';

test('parseJsonResponse parses valid JSON and throws readable message on HTML 413/504 proxy errors', async () => {
  const okRes = new Response(JSON.stringify({ ok: true }), { status: 200 });
  assert.deepEqual(await parseJsonResponse<{ ok: boolean }>(okRes, 'Fallback'), { ok: true });

  const err413 = new Response('<html><body>413 Request Entity Too Large</body></html>', { status: 413 });
  await assert.rejects(
    () => parseJsonResponse(err413, 'Upload failed'),
    /413/
  );

  const err504 = new Response('<html>Gateway Timeout</html>', { status: 504 });
  await assert.rejects(
    () => parseJsonResponse(err504, 'Timeout'),
    /504/
  );

  const jsonErr = new Response(JSON.stringify({ error: 'Format tidak valid' }), { status: 400 });
  await assert.rejects(
    () => parseJsonResponse(jsonErr, 'Fallback'),
    /Format tidak valid/
  );
});
