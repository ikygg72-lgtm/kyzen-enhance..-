const crypto = require('crypto');
const { hitpawPost, unwrap, getApiKey } = require('./_hitpaw');

const MODELS = new Set(['general_restore_1x', 'general_restore_2x', 'general_restore_4x', 'ultrahd_restore_2x', 'portrait_restore_1x', 'portrait_restore_2x', 'face_soft_2x', 'generative_1x', 'frame_interpolation']);
const RESOLUTIONS = {
  '720p': [1280, 720],
  '1080p': [1920, 1080],
  '2k': [2560, 1440],
  '4k': [3840, 2160],
  '8k': [7680, 4320]
};

function safeToken(token) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expected = crypto.createHmac('sha256', getApiKey()).update(parts[0]).digest();
  let actual;
  try { actual = Buffer.from(parts[1], 'hex'); } catch { return null; }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const url = new URL(payload.url);
    if (url.protocol !== 'https:' || !payload.exp || payload.exp < Date.now()) return null;
    if (!/^\.[a-z0-9]+$/i.test(payload.ext || '')) return null;
    return payload;
  } catch { return null; }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan.' });
  try {
    const payload = safeToken(req.body?.upload_token);
    if (!payload) return res.status(400).json({ error: 'Sesi upload tidak valid atau sudah kedaluwarsa. Unggah ulang videonya.' });

    const model = String(req.body?.model || 'general_restore_2x');
    const quality = String(req.body?.resolution || '1080p');
    if (!MODELS.has(model)) return res.status(400).json({ error: 'Mode video tidak tersedia.' });
    if (!RESOLUTIONS[quality]) return res.status(400).json({ error: 'Resolusi output tidak valid.' });

    const original = req.body?.original_resolution;
    let originalResolution;
    if (Array.isArray(original) && original.length === 2) {
      const w = Number(original[0]), h = Number(original[1]);
      if (Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w * h <= 36000000) originalResolution = [w, h];
    }

    const body = {
      video_url: payload.url,
      model_name: model,
      resolution: RESOLUTIONS[quality],
      extension: '.mp4'
    };
    if (originalResolution) body.original_resolution = originalResolution;
    if (model === 'frame_interpolation') {
      const frameRate = Number(req.body?.frame_rate);
      if (![30, 60, 120].includes(frameRate)) return res.status(400).json({ error: 'Target frame rate harus 30, 60, atau 120 FPS.' });
      body.frame_rate = frameRate;
    }

    const response = await hitpawPost('/api/video-enhancer', body);
    const task = unwrap(response);
    const jobId = task.job_id || task.data?.job_id;
    if (!jobId) throw new Error(task.message || 'Tugas video belum dapat dimulai.');
    return res.status(200).json({ job_id: jobId, consume_coins: task.consume_coins ?? null });
  } catch (error) {
    console.error('VIDEO ENHANCE:', error);
    return res.status(502).json({ error: error.message || 'Video gagal dikirim untuk diproses.' });
  }
};
