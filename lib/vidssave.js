
'use strict';

const crypto = require('node:crypto');
const { webcrypto } = crypto;
const axios = require('axios');

const API = 'https://api.vidssave.com/api/downloader-api';
const AUTH = '4c9b7d21';
const SVS = '20014';
const REQUEST_KEY = '3VIw1f6wsq4IWzs_8FBDGD8hnVHABHrqU5XsAAic6Dw';
const RESPONSE_KEY = 'k4hksOfg-Hl7qzJ1EX34d7kQ6_K5A_tClP7jzqOGbVM';
const SALT = '0fa23048626976c42dce53a8';
const COMMON = { domain: 'vidssave.com', siteDomain: 'my.vidssave.com' };
const FIELDS = {
  sb: 'sb630e8b3',
  time: 't37ae8b1a',
  payload: 'p011d8cb6'
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function b64urlToBuffer(value) {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized + '='.repeat((4 - normalized.length % 4) % 4), 'base64');
}
function bufferToB64url(value) {
  return Buffer.from(value).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function aad(id, path, kind, counter = 0) {
  return Buffer.from(JSON.stringify(['svs2', AUTH, SVS, id, path, kind, counter]));
}
async function importAes(keyText) {
  const raw = b64urlToBuffer(keyText);
  if (raw.length !== 32) throw new Error('Kunci Vidssave tidak valid.');
  return webcrypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function encryptRequest(path, params) {
  const id = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = await importAes(REQUEST_KEY);
  const innerPayload = bufferToB64url(Buffer.from(JSON.stringify({ ...COMMON, ...params }), 'utf8'));
  const inner = {
    [FIELDS.payload]: innerPayload,
    [FIELDS.time]: Math.floor(Date.now() / 1000),
    [FIELDS.sb]: SALT
  };
  const encrypted = await webcrypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(bufferToB64url(id), path, 'request', 0), tagLength: 128 },
    key,
    Buffer.from(JSON.stringify(inner))
  );
  return { request: bufferToB64url(Buffer.concat([id, iv, Buffer.from(encrypted)])), id: bufferToB64url(id) };
}
async function decryptResponse(encoded, path, id, counter = 0) {
  const packed = b64urlToBuffer(encoded);
  if (packed.length < 29) throw new Error('Respons Vidssave tidak lengkap.');
  // Response packets carry a 12-byte IV followed by AES-GCM ciphertext/tag.
  const iv = packed.subarray(0, 12);
  const cipherText = packed.subarray(12);
  const key = await importAes(RESPONSE_KEY);
  const plain = await webcrypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad(id, path, 'response', counter), tagLength: 128 },
    key,
    cipherText
  );
  const outer = JSON.parse(Buffer.from(plain).toString('utf8'));
  if (outer && typeof outer[FIELDS.payload] === 'string') {
    return JSON.parse(b64urlToBuffer(outer[FIELDS.payload]).toString('utf8'));
  }
  return outer;
}
async function post(path, params) {
  const encrypted = await encryptRequest(path, params);
  const form = new URLSearchParams({ auth: AUTH, svs: SVS, request: encrypted.request });
  const response = await axios.post(`${API}${path}`, form.toString(), {
    timeout: 30000,
    validateStatus: () => true,
    headers: {
      'User-Agent': UA,
      Origin: 'https://mm.vidssave.com',
      Referer: 'https://mm.vidssave.com/',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Accept: 'application/json, text/event-stream, */*'
    }
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Vidssave merespons HTTP ${response.status}.`);
  }
  const body = response.data;
  if (typeof body === 'string' && /(^|\n)\s*data:/m.test(body)) {
    const events = body.split(/\r?\n/).filter((line) => line.trim().startsWith('data:'));
    const decoded = [];
    let counter = 0;
    for (const line of events) {
      const value = line.replace(/^\\s*data:\s*/, '').trim();
      if (!value || value === '[DONE]') continue;
      counter += 1;
      decoded.push(await decryptResponse(value, path, encrypted.id, counter));
    }
    if (decoded.length) return decoded[decoded.length - 1];
  }
  if (typeof body === 'string') {
    try { return await decryptResponse(body.trim(), path, encrypted.id, 0); }
    catch (_) {
      try { return JSON.parse(body); } catch (__) { throw new Error('Respons Vidssave tidak dapat dibaca.'); }
    }
  }
  if (body && typeof body.data === 'string') return decryptResponse(body.data, path, encrypted.id, 0);
  return body && body.data !== undefined ? body.data : body;
}
function detectPlatform(input) {
  try {
    const host = new URL(input).hostname.toLowerCase();
    if (/(^|\.)tiktok\.com$/.test(host)) return 'tiktok';
  } catch (_) {}
  return null;
}

function normalizeType(item) {
  const explicit = String(item.type || '').toLowerCase();
  const format = String(item.format || '').toLowerCase();
  const mediaId = String(item.media_id || item.mediaId || item.id || '').toLowerCase();
  if (explicit === 'picture' || explicit === 'image') return 'image';
  if (explicit === 'audio') return 'audio';
  if (explicit === 'video') return 'video';
  if (mediaId.includes('audio')) return 'audio';
  if (/\.(jpg|jpeg|png|webp|gif|avif)$/.test(format) || /^(jpg|jpeg|png|webp|gif|avif)$/.test(format)) return 'image';
  if (/\.(mp3|m4a|aac|ogg|opus|wav)$/.test(format) || /^(mp3|m4a|aac|ogg|opus|wav)$/.test(format)) return 'audio';
  return 'video';
}
function makeItem(item) {
  const type = normalizeType(item);
  const format = String(item.format || '').replace(/^\./, '').toUpperCase();
  const rawSize = Number(item.size);
  return {
    type,
    format,
    quality: String(item.quality || item.resolution || item.label || '').trim(),
    url: String(item.download_url || item.url || '').trim(),
    size: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : null,
    content: item.resource_content || item.content || null,
    _key: `${type}|${format}|${String(item.quality || item.resolution || '')}`
  };
}
function collectResources(data) {
  const collected = [];
  const seen = new Set();
  const add = (resource) => {
    if (!resource || typeof resource !== 'object') return;
    const item = makeItem(resource);
    if (seen.has(item._key)) return;
    seen.add(item._key);
    collected.push(item);
  };
  (Array.isArray(data.resources) ? data.resources : []).forEach(add);
  (Array.isArray(data.media) ? data.media : []).forEach((media) => {
    (Array.isArray(media.resources) ? media.resources : []).forEach((resource) => {
      add({ ...resource, type: resource.type || media.type, media_id: resource.media_id || media.id });
    });
  });
  return collected;
}
async function resolveResource(item) {
  if (item.url) return item.url;
  if (!item.content) return '';
  const createdResponse = await post('/download/create', { request: item.content });
  const created = createdResponse?.data || createdResponse?.result || createdResponse || {};
  if (created.download_link) return created.download_link;
  const taskId = created.task_id || created.taskId || created.id;
  if (!taskId) return '';
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const progressResponse = await post('/download/progress', { task_id: taskId });
    const progress = progressResponse?.data || progressResponse?.result || progressResponse || {};
    if (progress.download_link) return progress.download_link;
    const status = String(progress.status || '').toLowerCase();
    if (status === 'failed' || status === 'error') {
      throw new Error(progress.message || 'Vidssave gagal membuat tautan unduhan.');
    }
  }
  throw new Error('Waktu tunggu unduhan Vidssave habis.');
}
function qualityScore(item) {
  const label = String(item.quality || '').toUpperCase();
  if (/ORIGIN|ORIGINAL/.test(label)) return 1000000;
  const pixels = label.match(/(\d{3,4})\s*P/);
  const kbps = label.match(/(\d{2,5})\s*KBPS/);
  const numeric = label.match(/\d+/);
  return pixels ? Number(pixels[1]) : kbps ? Number(kbps[1]) : numeric ? Number(numeric[0]) : 0;
}
async function scrape(url) {
  if (!detectPlatform(url)) throw new Error('URL TikTok tidak valid.');
  const platform = detectPlatform(url);
  const parsed = await post('/parse/link', { origin: 'source', link: url });
  const data = parsed?.data || parsed?.result || parsed || {};
  const resources = collectResources(data);
  const resolved = await Promise.all(resources.map(async (item) => ({
    ...item,
    url: await resolveResource(item)
  })));
  const clean = (type) => resolved
    .filter((item) => item.type === type && /^https?:\/\//i.test(item.url))
    .map(({ quality, format, size, url }) => ({ quality, format, size, url }))
    .sort((a, b) => qualityScore(b) - qualityScore(a));

  const author = data.author || {};
  return {
    id: data.id || data.aweme_id || '',
    title: data.title || data.desc || data.description || 'TikTok Media',
    author: {
      name: author.name || author.nickname || data.author_name || data.nickname || data.username || 'Unknown',
      id: author.id || data.author_id || ''
    },
    duration: data.duration || 0,
    thumbnail: data.thumbnail || data.cover || data.origin_cover || '',
    stats: data.stats || {
      likes: data.likes || 0,
      comments: data.comments || 0,
      published_at: data.published_at || ''
    },
    videos: clean('video'),
    audios: clean('audio'),
    images: clean('image'),
    platform
  };
}
module.exports = { detectPlatform, scrape };
