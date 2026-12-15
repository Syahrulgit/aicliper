export async function parseJsonResponse<T>(res: Response, fallbackError: string): Promise<T> {
  const rawText = await res.text();
  let parsed: unknown = null;

  if (rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      if (!res.ok) {
        if (res.status === 413) {
          throw new Error('Ukuran permintaan terlalu besar untuk server (413). Gunakan unggah bertahap atau file yang lebih kecil.');
        }
        if (res.status === 502 || res.status === 504) {
          throw new Error(`Koneksi ke server sempat terputus (${res.status}). Silakan coba lagi.`);
        }
        throw new Error(`${fallbackError} (HTTP ${res.status})`);
      }
      throw new Error(`Respons server tidak valid (${res.status}). Silakan coba lagi.`);
    }
  }

  if (!res.ok) {
    const serverMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `${fallbackError} (HTTP ${res.status})`;
    throw new Error(serverMsg);
  }

  return (parsed ?? {}) as T;
}
