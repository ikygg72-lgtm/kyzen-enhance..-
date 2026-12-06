const PRIMARY_API = 'https://brat.siputzx.my.id/iphone-quoted';
const FALLBACK_API = 'https://api.nexray.eu.cc/maker/iqc';

function safeImageType(contentType, buffer) {
  const type = (contentType || '').split(';')[0].trim().toLowerCase();
  if (type.startsWith('image/')) return type;
  if (buffer.length >= 8 &&
      buffer[0] === 0x89 && buffer[1] === 0x50 &&
      buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer.length >= 3 &&
      buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 6 &&
      buffer.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  if (buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

async function requestImage(url) {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'image/*,application/json' },
    signal: AbortSignal.timeout(40000)
  });

  if (!response.ok) {
    throw new Error(`Layanan IQC merespons ${response.status}`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.startsWith('image/')) {
    const buffer = Buffer.from(await response.arrayBuffer());
    const imageType = safeImageType(contentType, buffer);
    if (!buffer.length || !imageType) throw new Error('Respons API bukan gambar yang valid.');
    return { buffer, contentType: imageType };
  }

  // Some providers wrap the generated image in JSON.
  if (contentType.includes('application/json') || contentType.includes('text/')) {
    const payload = await response.json().catch(() => null);
    const imageUrl =
      payload?.url ||
      payload?.result ||
      payload?.image ||
      payload?.data?.url ||
      payload?.data?.image ||
      payload?.data?.result;

    if (typeof imageUrl === 'string' && /^https?:\/\//i.test(imageUrl)) {
      const imageResponse = await fetch(imageUrl, {
        headers: { Accept: 'image/*' },
        signal: AbortSignal.timeout(40000)
      });
      if (!imageResponse.ok) throw new Error('Gagal mengambil gambar hasil API.');
      const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());
      const imageType = safeImageType(imageResponse.headers.get('content-type'), imageBuffer);
      if (!imageBuffer.length || !imageType) throw new Error('URL hasil API tidak berisi gambar valid.');
      return { buffer: imageBuffer, contentType: imageType };
    }

    const base64 =
      payload?.base64 ||
      payload?.data?.base64 ||
      (typeof payload?.data === 'string' && payload.data.startsWith('data:image/') ? payload.data : null);

    if (typeof base64 === 'string') {
      const match = base64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      const raw = match ? match[2] : base64;
      const buffer = Buffer.from(raw, 'base64');
      const imageType = safeImageType(match?.[1] || '', buffer);
      if (buffer.length && imageType) return { buffer, contentType: imageType };
    }
  }

  throw new Error('Layanan IQC tidak mengembalikan gambar.');
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method tidak diizinkan.' });
  }

  try {
    const body = req.body || {};
    const messageText = String(body.messageText || '').trim();
    const time = String(body.time || '12.00').trim();
    const batteryPercentage = Number(body.batteryPercentage ?? 90);
    const carrierName = String(body.carrierName || 'AXIS').trim();
    const emojiStyle = String(body.emojiStyle || 'apple').trim();

    if (!messageText) return res.status(400).json({ error: 'Teks pesan tidak boleh kosong.' });
    if (messageText.length > 2000) return res.status(400).json({ error: 'Maksimal 2000 karakter.' });
    if (!/^(?:[01]\d|2[0-3])\.[0-5]\d$/.test(time)) {
      return res.status(400).json({ error: 'Format waktu harus HH.MM.' });
    }
    if (!Number.isInteger(batteryPercentage) || batteryPercentage < 1 || batteryPercentage > 100) {
      return res.status(400).json({ error: 'Battery percentage harus 1 sampai 100.' });
    }
    if (!carrierName || carrierName.length > 30) {
      return res.status(400).json({ error: 'Nama operator tidak valid.' });
    }
    if (!['apple', 'google'].includes(emojiStyle)) {
      return res.status(400).json({ error: 'Emoji style tidak valid.' });
    }

    const primaryUrl = new URL(PRIMARY_API);
    primaryUrl.search = new URLSearchParams({
      time,
      batteryPercentage: String(batteryPercentage),
      carrierName,
      messageText,
      emojiStyle
    }).toString();

    let image;
    try {
      image = await requestImage(primaryUrl.toString());
    } catch (primaryError) {
      console.warn('IQC primary API failed:', primaryError.message);
      const fallbackUrl = new URL(FALLBACK_API);
      fallbackUrl.searchParams.set('text', messageText);
      image = await requestImage(fallbackUrl.toString());
    }

    res.setHeader('Content-Type', image.contentType);
    res.setHeader('Content-Length', String(image.buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(image.buffer);
  } catch (error) {
    console.error('IQC GENERATOR:', error);
    return res.status(502).json({
      error: error.message || 'Gagal membuat gambar IQC. Silakan coba lagi.'
    });
  }
};
