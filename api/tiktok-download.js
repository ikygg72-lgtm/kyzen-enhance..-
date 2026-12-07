'use strict';

const ALLOWED_HOSTS = [
  'tiktokcdn.com', 'tiktokv.com', 'tiktok.com',
  'byteoversea.com', 'ibytedtos.com', 'muscdn.com',
  'tikwm.com', 'snaptik.fi', 'vidssave.com'
];
const MAX_BYTES = 100 * 1024 * 1024;
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/128.0.0.0 Mobile Safari/537.36';

function isAllowedUrl(value) {
  let parsed;
  try { parsed = new URL(value); } catch { return false; }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return false;
  const host = parsed.hostname.toLowerCase();
  return ALLOWED_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}
function extensionFor(type) {
  const mime = String(type || '').split(';')[0].trim().toLowerCase();
  return ({
    'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
    'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac',
    'audio/ogg': 'ogg', 'audio/opus': 'opus',
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'
  })[mime] || '';
}
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method tidak diizinkan.' });
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const mediaUrl = String(req.body?.url || '').trim();
    const kind = String(req.body?.kind || 'video').toLowerCase();
    if (!['video', 'audio', 'image'].includes(kind)) return res.status(400).json({ error: 'Jenis media tidak valid.' });
    if (!mediaUrl || mediaUrl.length > 8192 || !isAllowedUrl(mediaUrl)) {
      return res.status(400).json({ error: 'Sumber media tidak diizinkan atau URL tidak valid.' });
    }

    let target = mediaUrl;
    let upstream;
    for (let hop = 0; hop <= 3; hop++) {
      if (!isAllowedUrl(target)) throw new Error('Pengalihan ke domain yang tidak diizinkan ditolak.');
      upstream = await fetch(target, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': UA, Referer: 'https://www.tiktok.com/', Accept: '*/*' }
      });
      if ([301, 302, 303, 307, 308].includes(upstream.status)) {
        const location = upstream.headers.get('location');
        if (!location || hop === 3) throw new Error('Terlalu banyak pengalihan sumber media.');
        target = new URL(location, target).toString();
        continue;
      }
      break;
    }
    if (!upstream || !upstream.ok) throw new Error(`Sumber media merespons HTTP ${upstream?.status || 502}.`);

    const contentType = upstream.headers.get('content-type') || '';
    const finalUrl = new URL(target);
    const pathExtension = (finalUrl.pathname.match(/\.([a-z0-9]{2,5})$/i) || [])[1]?.toLowerCase();
    const knownExtensions = new Set(['mp4', 'mov', 'webm', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'jpg', 'jpeg', 'png', 'webp']);
    const normalizedType = contentType.split(';')[0].trim().toLowerCase();
    const fallbackExtension = kind === 'video' ? 'mp4' : kind === 'audio' ? 'm4a' : 'jpg';
    const extension = extensionFor(contentType) || (knownExtensions.has(pathExtension) ? pathExtension : normalizedType === 'application/octet-stream' ? fallbackExtension : '');
    const validType = /^(video|audio|image)\//.test(normalizedType) || normalizedType === 'application/octet-stream';
    if (!extension || !validType) throw new Error('Sumber tidak mengembalikan file video, audio, atau gambar yang didukung.');

    const declaredLength = Number(upstream.headers.get('content-length') || 0);
    if (declaredLength > MAX_BYTES) throw new Error('Ukuran media melebihi batas 100 MB.');
    const chunks = [];
    let total = 0;
    if (upstream.body) {
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) {
          await reader.cancel();
          throw new Error('Ukuran media melebihi batas 100 MB.');
        }
        chunks.push(Buffer.from(value));
      }
    }
    const buffer = Buffer.concat(chunks, total);
    if (!buffer.length) throw new Error('File media yang diterima kosong.');

    const filename = `kyzen-tiktok-${Date.now()}.${extension}`;
    res.setHeader('Content-Type', normalizedType === 'application/octet-stream' ? 'application/octet-stream' : normalizedType);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(buffer);
  } catch (error) {
    console.error('KYZEN TIKTOK DOWNLOAD:', error);
    const message = error.name === 'AbortError'
      ? 'Waktu download habis. Silakan coba lagi.'
      : (error.message || 'Gagal mengunduh media TikTok.');
    if (!res.headersSent) return res.status(502).json({ error: message });
    return res.end();
  } finally {
    clearTimeout(timeout);
  }
};
