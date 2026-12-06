const { hitpawPost, unwrap } = require('./_hitpaw');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method tidak diizinkan.' });
  const jobId = String(req.query.job_id || '').trim();
  if (!jobId || jobId.length > 200) return res.status(400).json({ error: 'Job ID tidak valid.' });

  try {
    const payload = await hitpawPost('/api/task-status', { job_id: jobId });
    const task = unwrap(payload);
    return res.status(200).json({
      status: task.status || 'PROCESSING',
      res_url: task.res_url || null,
      error: task.status === 'ERROR' ? 'HitPaw gagal memproses foto.' : null
    });
  } catch (error) {
    console.error('KYZEN STATUS:', error);
    return res.status(502).json({ error: error.message || 'Gagal memeriksa status HitPaw.' });
  }
};
