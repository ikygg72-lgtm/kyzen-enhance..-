
const Busboy = require('busboy');
const { BASE, getApiKey, unwrap, hitpawPost } = require('./_hitpaw');

module.exports.config = { api: { bodyParser: false } };

function readMultipart(req) {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = Busboy({ headers: req.headers, limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
    } catch (error) { return reject(new Error('Format upload tidak valid.')); }

    let fileBuffer = null;
    let fileName = 'photo.jpg';
    let mimeType = 'image/jpeg';
    let modelName = 'general_2x';
    let tooLarge = false;

    bb.on('file', (field, stream, info) => {
      if (field !== 'image') { stream.resume(); return; }
      fileName = info.filename || fileName;
      mimeType = (info.mimeType || 'image/jpeg').toLowerCase();
      const chunks = [];
      stream.on('data', chunk => chunks.push(chunk));
      stream.on('limit', () => { tooLarge = true; });
      stream.on('end', () => { fileBuffer = Buffer.concat(chunks); });
    });
    bb.on('field', (name, value) => {
      if (name === 'model_name') modelName = value;
    });
    bb.on('error', reject);
    bb.on('finish', () => {
      if (tooLarge) return reject(new Error('Ukuran foto maksimal 20 MB.'));
      if (!fileBuffer?.length) return reject(new Error('File foto tidak ditemukan.'));
      resolve({ fileBuffer, fileName, mimeType, modelName });
    });
    req.pipe(bb);
  });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method tidak diizinkan.' });
  try {
    getApiKey();
    const { fileBuffer, fileName, mimeType, modelName } = await readMultipart(req);
    const formats = {
      'image/jpeg': { ext: 'jpg', type: 'image/jpeg' },
      'image/jpg': { ext: 'jpg', type: 'image/jpeg' },
      'image/png': { ext: 'png', type: 'image/png' },
      'image/webp': { ext: 'webp', type: 'image/webp' }
    };
    const format = formats[mimeType];
    if (!format) return res.status(400).json({ error: 'Format harus JPG, PNG, atau WebP.' });

    const allowedModels = new Set([
      'general_2x','general_4x','face_natural_2x','face_natural_4x',
      'face_clear_2x','face_clear_4x','high_fidelity_2x','high_fidelity_4x',
      'detail_denoise_1x'
    ]);
    if (!allowedModels.has(modelName)) return res.status(400).json({ error: 'Model AI tidak valid.' });

    const preResp = await hitpawPost('/api/oss/presign-put', {
      filename: `kyzen-enhance-${Date.now()}.${format.ext}`,
      content_type: format.type,
      expire_seconds: 1800
    });
    const upload = unwrap(preResp);
    if (!upload.upload_url || !upload.access_url) throw new Error('HitPaw tidak memberikan URL upload.');

    const uploadResp = await fetch(upload.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': upload.content_type || format.type },
      body: fileBuffer
    });
    if (!uploadResp.ok) throw new Error(`Upload ke penyimpanan HitPaw gagal (${uploadResp.status}).`);

    const taskResp = await hitpawPost('/api/photo-enhancer', {
      model_name: modelName,
      img_url: upload.access_url,
      extension: `.${format.ext}`,
      exif: true,
      DPI: 300
    });
    const task = unwrap(taskResp);
    const jobId = task.job_id || task.data?.job_id;
    if (!jobId) throw new Error(taskResp.message || 'HitPaw tidak mengembalikan Job ID.');

    return res.status(200).json({ job_id: jobId, file_name: fileName });
  } catch (error) {
    console.error('KYZEN ENHANCE:', error);
    return res.status(500).json({ error: error.message || 'Gagal memulai enhancement.' });
  }
};
