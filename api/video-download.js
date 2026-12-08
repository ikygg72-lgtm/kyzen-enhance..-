const { hitpawPost, unwrap } = require('./_hitpaw');
const { Readable } = require('stream');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).end('Metode tidak diizinkan.');
  const jobId = String(req.query.job_id || '').trim();
  if (!/^[a-zA-Z0-9_-]{8,200}$/.test(jobId)) return res.status(400).end('ID hasil tidak valid.');
  try {
    const statusResponse = await hitpawPost('/api/task-status', { job_id: jobId });
    const task = unwrap(statusResponse);
    if (task.status !== 'COMPLETED' || !task.res_url) return res.status(409).end('Video belum selesai diproses.');
    const resultUrl = new URL(task.res_url);
    if (resultUrl.protocol !== 'https:') return res.status(502).end('Alamat hasil tidak aman.');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    const fileResponse = await fetch(resultUrl.toString(), { signal: controller.signal });
    clearTimeout(timeout);
    if (!fileResponse.ok || !fileResponse.body) return res.status(502).end('Hasil video tidak dapat diambil.');
    const contentType = fileResponse.headers.get('content-type') || 'video/mp4';
    if (!contentType.startsWith('video/')) return res.status(502).end('Format hasil tidak sesuai.');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', req.query.inline === '1' ? 'inline; filename="kyzen-video-enhanced.mp4"' : 'attachment; filename="kyzen-video-enhanced.mp4"');
    res.setHeader('Cache-Control', 'no-store');
    const length = fileResponse.headers.get('content-length');
    if (length) res.setHeader('Content-Length', length);
    Readable.fromWeb(fileResponse.body).pipe(res);
  } catch (error) {
    console.error('VIDEO DOWNLOAD:', error);
    if (!res.headersSent) return res.status(502).end('Gagal menyiapkan unduhan video.');
    res.end();
  }
};
