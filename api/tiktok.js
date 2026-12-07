'use strict';
const axios = require('axios');
const { scrape: mobileScrape } = require('../lib/tiktokmobile');
const scrapers = require('../lib/scrapers');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36';
const abs = (u) => u && u.startsWith('/') ? `https://www.tikwm.com${u}` : u;

function formatDuration(value) {
  let seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--';
  seconds = Math.round(seconds);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function result(title, creator, items, mediaType = 'video', duration = 0, thumbnail = '') {
  const qualities = (items || [])
    .filter((x) => x && /^https:\/\//i.test(x.url || ''))
    .map((x, i) => ({
      label: x.quality || (mediaType === 'image' ? `Photo ${i + 1}` : mediaType === 'audio' ? 'Audio' : `Quality ${i + 1}`),
      url: x.url,
      type: x.type || mediaType
    }));
  if (!qualities.length) throw new Error('Sumber downloader tidak memberikan tautan media.');
  return {
    title: title || 'TikTok',
    creator: creator || 'Unknown',
    duration: formatDuration(duration),
    durationSeconds: Number.isFinite(Number(duration)) ? Number(duration) : 0,
    thumbnail: /^https:\/\//i.test(thumbnail || '') ? thumbnail : '',
    qualities,
    mediaType
  };
}

async function tikwm(url) {
  let last;
  for (const endpoint of ['https://www.tikwm.com/api/', 'https://tikwm.com/api/']) {
    try {
      const r = await axios.post(endpoint, new URLSearchParams({ url, hd: '1' }).toString(), {
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: 'application/json, text/plain, */*' },
        timeout: 25000
      });
      const b = r.data;
      if (!b || b.code !== 0 || !b.data) throw new Error(b?.msg || 'TikWM tidak memberikan data.');
      const d = b.data;
      const images = Array.isArray(d.images) ? d.images.map(abs).filter(Boolean) : [];
      const thumb = abs(d.cover || d.origin_cover || d.ai_dynamic_cover || '');
      if (images.length) {
        const items = images.map((u, i) => ({ url: u, quality: `Photo ${i + 1}`, type: 'image' }));
        if (d.music) items.push({ url: abs(d.music), quality: 'Audio', type: 'audio' });
        return result(d.title, d.author?.nickname || d.author?.unique_id, items, 'image', d.duration, thumb);
      }
      const vids = [d.hdplay, d.play].filter(Boolean).map((u, i) => ({ url: abs(u), quality: i === 0 ? 'HD' : 'Standard', type: 'video' }));
      if (vids.length) {
        const items = [...vids];
        if (d.music) items.push({ url: abs(d.music), quality: 'Audio', type: 'audio' });
        return result(d.title, d.author?.nickname || d.author?.unique_id, items, 'video', d.duration, thumb);
      }
      if (d.music) return result(d.title, d.author?.nickname, [{ url: abs(d.music), quality: 'Audio', type: 'audio' }], 'audio', d.duration, thumb);
      throw new Error('TikWM tidak menemukan media.');
    } catch (e) { last = e; }
  }
  throw last || new Error('TikWM gagal dihubungi.');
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
    try { parsed = new URL(url); } catch { return res.status(400).json({ error: 'Format URL tidak valid.' }); }
    if (!['http:', 'https:'].includes(parsed.protocol) || !/(^|\.)tiktok\.com$/i.test(parsed.hostname)) {
      return res.status(400).json({ error: 'Hanya tautan TikTok yang didukung.' });
    }

    const errors = [];
    try {
      const m = await mobileScrape(url);
      if (m.isSlideshow && m.images?.length) {
        const items = m.images.map((x, i) => ({ url: x, quality: `Photo ${i + 1}`, type: 'image' }));
        if (m.music) items.push({ url: m.music, quality: 'Audio', type: 'audio' });
        return res.status(200).json(result(m.desc, m.author, items, 'image', m.duration, m.thumbnail));
      }
      if (m.videoUrls?.length) {
        const items = m.videoUrls.map((x, i) => ({ url: x, quality: `Video ${i + 1}`, type: 'video' }));
        if (m.music) items.push({ url: m.music, quality: 'Audio', type: 'audio' });
        return res.status(200).json(result(m.desc, m.author, items, 'video', m.duration, m.thumbnail));
      }
      errors.push('TikTok Mobile API: media tidak ditemukan');
    } catch (e) { errors.push(`TikTok Mobile API: ${e.message}`); }

    try {
      const data = await tikwm(url);
      return res.status(200).json(data);
    } catch (e) { errors.push(`TikWM: ${e.message}`); }

    try {
      const data = await scrapers.snaptik(url);
      const items = (data.items || []).map((x) => ({ url: x.url, quality: x.kind, type: x.kind }));
      return res.status(200).json(result(data.title, '', items, items[0]?.type || 'video'));
    } catch (e) { errors.push(`Snaptik: ${e.message}`); }

    return res.status(502).json({ error: 'Semua sumber downloader gagal. ' + errors.join(' | ') });
  } catch (e) {
    console.error('KYZEN TIKTOK API:', e);
    return res.status(502).json({ error: typeof e?.message === 'string' ? e.message : 'Gagal memproses TikTok.' });
  }
};
