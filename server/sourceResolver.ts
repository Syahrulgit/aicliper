import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import path from 'node:path';

const ALLOWED_HOST_SUFFIXES = [
  'storage.googleapis.com',
  'supabase.co',
  'r2.dev',
  'cloudfront.net',
  'amazonaws.com',
  'digitaloceanspaces.com',
];

const BLOCKED_HOSTS = [
  'youtube.com', 'youtu.be', 'youtube-nocookie.com',
  'tiktok.com', 'tiktokcdn.com', 'tiktokv.com',
];

const blockedIPv4 = new BlockList();
[
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10],
  ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
].forEach(([network, prefix]) => blockedIPv4.addSubnet(network as string, prefix as number, 'ipv4'));

const blockedIPv6 = new BlockList();
[
  ['::', 128], ['::1', 128], ['::ffff:0:0', 96], ['64:ff9b::', 96],
  ['100::', 64], ['2001:2::', 48], ['2001:db8::', 32],
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
].forEach(([network, prefix]) => blockedIPv6.addSubnet(network as string, prefix as number, 'ipv6'));

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blockedIPv4.check(address, 'ipv4');
  if (family === 6) return blockedIPv6.check(address, 'ipv6');
  return true;
}

function validateHost(hostname: string): void {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (BLOCKED_HOSTS.some((item) => host === item || host.endsWith('.' + item))) {
    throw new Error('Tautan YouTube/TikTok tidak dapat diimpor sebagai file media langsung. Gunakan sumber file asli yang berizin.');
  }
  if (isIP(host) || !ALLOWED_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith('.' + suffix))) {
    throw new Error('Host sumber belum didukung. Gunakan tautan HTTPS langsung dari penyimpanan file yang didukung.');
  }
}

async function assertPublicHost(hostname: string): Promise<void> {
  validateHost(hostname);
  const records = await lookup(hostname, { all: true, verbatim: true });
  if (!records.length || records.some((record) => isPrivateAddress(record.address))) {
    throw new Error('Alamat sumber tidak aman atau tidak dapat dijangkau.');
  }
}

export async function importAuthorizedMediaUrl(
  rawUrl: string,
  destination: string,
  maxBytes: number
): Promise<{ originalName: string; mimeType: string; sizeBytes: number }> {
  let current: URL;
  try { current = new URL(rawUrl); } catch { throw new Error('Masukkan tautan file media yang valid.'); }
  if (current.protocol !== 'https:' || current.username || current.password) {
    throw new Error('Hanya tautan HTTPS publik yang didukung.');
  }

  let response: Response | undefined;
  for (let redirect = 0; redirect <= 4; redirect += 1) {
    await assertPublicHost(current.hostname);
    response = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(30000),
      headers: { Accept: 'video/*,audio/*,application/octet-stream;q=0.9' },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location || redirect === 4) throw new Error('Pengalihan tautan sumber tidak valid atau terlalu banyak.');
      current = new URL(location, current);
      if (current.protocol !== 'https:' || current.username || current.password) {
        throw new Error('Pengalihan ke sumber non-HTTPS ditolak.');
      }
      continue;
    }
    break;
  }

  if (!response?.ok || !response.body) {
    throw new Error(`Sumber tidak dapat diunduh (HTTP ${response?.status ?? 'unknown'}).`);
  }

  const mimeType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const allowedMime = mimeType.startsWith('video/') || mimeType.startsWith('audio/') ||
    mimeType === 'application/octet-stream' || mimeType === 'binary/octet-stream';
  if (!allowedMime) throw new Error('Tautan tidak mengarah ke file video/audio yang didukung.');

  const declaredSize = Number(response.headers.get('content-length') || 0);
  if (declaredSize > maxBytes) throw new Error('Ukuran file sumber melebihi batas maksimum unggahan.');

  let received = 0;
  const byteLimit = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      if (received > maxBytes) {
        callback(new Error('Ukuran file sumber melebihi batas maksimum unggahan.'));
        return;
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(response.body as import('node:stream/web').ReadableStream),
      byteLimit,
      fs.createWriteStream(destination, { flags: 'wx' })
    );
  } catch (error) {
    await fs.promises.unlink(destination).catch(() => {});
    throw error;
  }

  if (received === 0) {
    await fs.promises.unlink(destination).catch(() => {});
    throw new Error('File sumber kosong.');
  }

  const urlName = decodeURIComponent(path.basename(current.pathname)).replace(/[^a-zA-Z0-9._-]/g, '_');
  const originalName = urlName && urlName.includes('.') ? urlName.slice(0, 100) : 'imported-media.mp4';
  return { originalName, mimeType, sizeBytes: received };
}
