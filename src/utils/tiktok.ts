export type ParsedTikTokUrl =
  | { valid: true; canonicalUrl: string; videoId: string }
  | { valid: false; error: string };

const TIKTOK_VIDEO_PATH = /^\/@[^/]+\/video\/(\d+)\/?$/;

export function parseTikTokUrl(rawInput: string): ParsedTikTokUrl {
  const trimmed = rawInput.trim();
  if (!trimmed) return { valid: false, error: 'Masukkan tautan video TikTok terlebih dahulu.' };

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return { valid: false, error: 'Format tautan TikTok tidak valid.' };
  }

  if (!['tiktok.com', 'www.tiktok.com'].includes(parsed.hostname.toLowerCase())) {
    return { valid: false, error: 'Gunakan tautan video lengkap dari tiktok.com. Tautan pendek belum didukung pada tahap ini.' };
  }

  const match = parsed.pathname.match(TIKTOK_VIDEO_PATH);
  if (!match) {
    return { valid: false, error: 'Gunakan tautan video publik lengkap: tiktok.com/@akun/video/ID.' };
  }

  return {
    valid: true,
    videoId: match[1],
    canonicalUrl: `https://www.tiktok.com/@${parsed.pathname.split('/')[1].slice(1)}/video/${match[1]}`,
  };
}
