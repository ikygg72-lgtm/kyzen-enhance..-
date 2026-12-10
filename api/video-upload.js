const crypto = require('crypto');
const { hitpawPost, unwrap, getApiKey } = require('./_hitpaw');

const TYPES = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm'
};

function sign(value) {
  return crypto.createHmac('sha256', getApiKey()).update(value).digest('hex');
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan.' });
  try {
    const filename = String(req.body?.filename || 'video.mp4').split(/[\\/]/).pop().slice(0, 120);
    const ext = (filename.match(/\.[a-z0-9]+$/i) || ['.mp4'])[0].toLowerCase();
    const contentType = TYPES[ext];
    if (!contentType) return res.status(400).json({ error: 'Gunakan video MP4, MOV, AVI, MKV, atau WebM.' });

    const presignResp = await hitpawPost('/api/oss/presign-put', {
      filename: `kyzen-video-${Date.now()}${ext}`,
      content_type: contentType,
      expire_seconds: 1800
    });
    const data = unwrap(presignResp);
    let uploadUrl, accessUrl;
    try { uploadUrl = new URL(data.upload_url); accessUrl = new URL(data.access_url); } catch { throw new Error('Alamat upload tidak valid.'); }
    if (uploadUrl.protocol !== 'https:' || accessUrl.protocol !== 'https:') throw new Error('Alamat upload tidak aman.');
    if (!data.upload_url || !data.access_url || !data.content_type) {
      throw new Error('Respons pre-signed upload HitPaw tidak lengkap.');
    }
    if (data.content_type !== contentType) {
      throw new Error(`Content-Type upload tidak cocok. Diharapkan ${contentType}, diterima ${data.content_type}.`);
    }

    const presignExpiry = Number(data.expire_at);
    const expires = Number.isFinite(presignExpiry) && presignExpiry > 0
      ? Math.min(presignExpiry * 1000, Date.now() + 30 * 60 * 1000)
      : Date.now() + 30 * 60 * 1000;
    const payload = Buffer.from(JSON.stringify({ url: data.access_url, ext, exp: expires })).toString('base64url');
    const token = `${payload}.${sign(payload)}`;
    return res.status(200).json({ upload_url: data.upload_url, content_type: data.content_type, upload_token: token });
  } catch (error) {
    console.error('VIDEO UPLOAD INIT:', error);
    return res.status(502).json({ error: error.message || 'Gagal menyiapkan upload video.' });
  }
};
