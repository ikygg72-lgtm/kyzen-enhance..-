
'use strict';

const { scrape, detectPlatform } = require('../lib/vidssave');

function normalizeDuration(value) {
  if (typeof value === 'string' && value.trim()) return value;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method tidak diizinkan.' });
  }

  try {
    const url = String(req.body?.url || '').trim();
    if (!url || url.length > 2048) return res.status(400).json({ error: 'URL TikTok tidak valid.' });

    let parsed;
    try { parsed = new URL(url); } catch (_) {
      return res.status(400).json({ error: 'Format URL tidak valid.' });
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !/(^|\.)tiktok\.com$/i.test(parsed.hostname) || !detectPlatform(url)) {
      return res.status(400).json({ error: 'Hanya tautan TikTok yang didukung.' });
    }

    const result = await scrape(url);
    const videos = Array.isArray(result.videos) ? result.videos : [];
    const images = Array.isArray(result.images) ? result.images : [];
    const audios = Array.isArray(result.audios) ? result.audios : [];
    let mediaType = 'video';
    let sourceItems = videos;

    if (!sourceItems.length && images.length) {
      mediaType = 'image';
      sourceItems = images;
    } else if (!sourceItems.length && audios.length) {
      mediaType = 'audio';
      sourceItems = audios;
    }

    const qualities = sourceItems
      .filter((item) => item && /^https?:\/\//i.test(item.url || ''))
      .map((item, index) => ({
        label: `${item.quality || (mediaType === 'image' ? `Photo ${index + 1}` : mediaType === 'audio' ? 'Audio' : `Quality ${index + 1}`)}${item.format ? ` · ${String(item.format).toUpperCase()}` : ''}${item.size ? ` · ${item.size}` : ''}`,
        url: item.url
      }));

    if (!qualities.length) {
      return res.status(502).json({ error: 'Vidssave tidak memberikan tautan media yang bisa diunduh.' });
    }

    return res.status(200).json({
      title: result.title || 'TikTok Video',
      creator: result.author?.name || 'Unknown',
      duration: normalizeDuration(result.duration),
      thumbnail: result.thumbnail || images[0]?.url || '',
      qualities,
      mediaType
    });
  } catch (error) {
    console.error('KYZEN TIKTOK DOWNLOADER:', error);
    const message =
      typeof error === 'string' ? error :
      typeof error?.message === 'string' ? error.message :
      error && typeof error === 'object' ? JSON.stringify(error) :
      'Gagal memproses video TikTok.';

    return res.status(502).json({
      error: message || 'Gagal memproses video TikTok.'
    });
  }
};
