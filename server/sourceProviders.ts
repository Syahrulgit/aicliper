import { parseYouTubeUrl } from '../src/utils/youtube.ts';
import { parseTikTokUrl } from '../src/utils/tiktok.ts';

export type SourceClassification =
  | {
      kind: 'platform-link';
      platform: 'youtube' | 'tiktok';
      canonicalUrl: string;
      acquisition: 'authorized-media-required';
      message: string;
    }
  | {
      kind: 'direct-media-link';
      url: string;
      acquisition: 'direct-import';
    }
  | {
      kind: 'unsupported-link';
      acquisition: 'unsupported';
      message: string;
    };

const DIRECT_MEDIA_HOSTS = [
  'storage.googleapis.com',
  'supabase.co',
  'r2.dev',
  'cloudfront.net',
  'amazonaws.com',
  'digitaloceanspaces.com',
];

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
]);

function isHostOrSubdomain(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith(`.${suffix}`);
}

/**
 * Classifies a user-supplied source URL without attempting to extract protected
 * platform streams. Platform links are routed to an authorized acquisition
 * path; direct media URLs continue through the existing hardened importer.
 */
export function classifySourceUrl(rawInput: string): SourceClassification {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      kind: 'unsupported-link',
      acquisition: 'unsupported',
      message: 'Masukkan tautan video terlebih dahulu.',
    };
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return {
      kind: 'unsupported-link',
      acquisition: 'unsupported',
      message: 'Format tautan tidak valid.',
    };
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    return {
      kind: 'unsupported-link',
      acquisition: 'unsupported',
      message: 'Gunakan tautan HTTPS publik tanpa kredensial atau port khusus.',
    };
  }

  if (YOUTUBE_HOSTS.has(host)) {
    const parsed = parseYouTubeUrl(url.toString());
    if (!parsed.valid) {
      return {
        kind: 'unsupported-link',
        acquisition: 'unsupported',
        message: parsed.error,
      };
    }
    return {
      kind: 'platform-link',
      platform: 'youtube',
      canonicalUrl: parsed.canonicalUrl,
      acquisition: 'authorized-media-required',
      message: 'Tautan YouTube dikenali. File media hanya dapat diambil melalui akses resmi/berizin untuk konten tersebut.',
    };
  }

  if (TIKTOK_HOSTS.has(host)) {
    if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
      return {
        kind: 'platform-link',
        platform: 'tiktok',
        canonicalUrl: url.toString(),
        acquisition: 'authorized-media-required',
        message: 'Tautan pendek TikTok dikenali, tetapi perlu diarahkan ke video kanonis dan akses media yang diizinkan.',
      };
    }
    const parsed = parseTikTokUrl(url.toString());
    if (!parsed.valid) {
      return {
        kind: 'unsupported-link',
        acquisition: 'unsupported',
        message: parsed.error,
      };
    }
    return {
      kind: 'platform-link',
      platform: 'tiktok',
      canonicalUrl: parsed.canonicalUrl,
      acquisition: 'authorized-media-required',
      message: 'Tautan TikTok dikenali. File media hanya dapat diambil melalui akses resmi/berizin untuk konten tersebut.',
    };
  }

  if (DIRECT_MEDIA_HOSTS.some((suffix) => isHostOrSubdomain(host, suffix))) {
    return {
      kind: 'direct-media-link',
      url: url.toString(),
      acquisition: 'direct-import',
    };
  }

  return {
    kind: 'unsupported-link',
    acquisition: 'unsupported',
    message: 'Sumber belum didukung. Gunakan tautan platform yang dikenali atau URL file media langsung dari penyimpanan yang didukung.',
  };
}
