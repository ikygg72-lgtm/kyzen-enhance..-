const { hitpawPost, unwrap } = require('./_hitpaw');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).end('Method tidak diizinkan.');
  const jobId = String(req.query.job_id || '').trim();
  if (!jobId || jobId.length > 200) return res.status(400).end('Job ID tidak valid.');

  try {
    const payload = await hitpawPost('/api/task-status', { job_id: jobId });
    const task = unwrap(payload);
    if (task.status !== 'COMPLETED' || !task.res_url) {
      return res.status(409).end('Hasil belum siap.');
    }

    const parsed = new URL(task.res_url);
    if (parsed.protocol !== 'https:') return res.status(502).end('URL hasil tidak aman.');

    const imageResponse = await fetch(parsed.toString());
    if (!imageResponse.ok) throw new Error('Gagal mengambil hasil gambar dari HitPaw.');
    const contentType = imageResponse.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) throw new Error('HitPaw tidak mengembalikan file gambar.');

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'inline; filename="kyzen-enhanced.jpg"');
    const buffer = Buffer.from(await imageResponse.arrayBuffer());
    return res.status(200).send(buffer);
  } catch (error) {
    console.error('KYZEN RESULT:', error);
    return res.status(502).end(error.message || 'Gagal mengambil hasil AI.');
  }
};
