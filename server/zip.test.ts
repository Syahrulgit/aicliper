import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildZipArchive } from './zip.ts';

const execFileAsync = promisify(execFile);

test('buildZipArchive produces valid ZIP archive readable by python zipfile', async () => {
  const buf = buildZipArchive([
    { filename: 'klip-1.mp4', data: Buffer.from('fake-mp4-payload-1') },
    { filename: 'caption-dan-hashtag.txt', data: Buffer.from('Caption podcast #podcast') },
  ]);

  const tmpZip = path.join(os.tmpdir(), `zip-test-${Date.now()}.zip`);
  await fs.writeFile(tmpZip, buf);

  try {
    const { stdout } = await execFileAsync('python3', [
      '-c',
      `import zipfile, sys; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(','.join(z.namelist()))`,
      tmpZip,
    ]);
    assert.equal(stdout.trim(), 'klip-1.mp4,caption-dan-hashtag.txt');
  } finally {
    await fs.unlink(tmpZip).catch(() => {});
  }
});
