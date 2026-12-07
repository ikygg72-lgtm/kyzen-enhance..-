const { CLIENT_ID, BASE_URL } = require('./_jamendo');

function fail(res, status, message) {
  return res.status(status).json({ error: message });
}

module.exports = async (req, res) => {
  if (req.method !== 'GET') return fail(res, 405, 'Method tidak diizinkan.');
  const query = String(req.query?.q || '').trim();
  if (!query) return fail(res, 400, 'Masukkan judul lagu atau nama artis.');
  if (query.length > 120) return fail(res, 400, 'Pencarian maksimal 120 karakter.');

  const url = new URL(`${BASE_URL}/tracks/`);
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '25');
  url.searchParams.set('search', query);
  url.searchParams.set('type', 'single albumtrack');
  url.searchParams.set('audioformat', 'mp31');
  url.searchParams.set('audiodlformat', 'mp32');
  url.searchParams.set('imagesize', '200');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`Jamendo HTTP ${response.status}`);
    const payload = await response.json();
    const tracks = Array.isArray(payload.results?.[0]?.tracks)
      ? payload.results[0].tracks
      : Array.isArray(payload.results) ? payload.results : [];

    const safeTracks = tracks.map(track => {
      const allowed = track.audiodownload_allowed === true && Boolean(track.audiodownload);
      return {
        id: String(track.id || ''),
        title: String(track.name || 'Tanpa judul'),
        artist: String(track.artist_name || 'Artis tidak diketahui'),
        duration: Number(track.duration) || 0,
        image: String(track.album_image || track.image || ''),
        preview: String(track.audio || ''),
        download: allowed ? String(track.audiodownload) : '',
        downloadAllowed: allowed,
        license: String(track.license_ccurl || ''),
        source: String(track.shareurl || '')
      };
    }).filter(track => track.id && track.preview);

    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    return res.status(200).json({ results: safeTracks, total: safeTracks.length });
  } catch (error) {
    console.error('JAMENDO MUSIC:', error?.message || error);
    return fail(res, 502, 'Layanan musik sedang tidak bisa dihubungi. Coba lagi sebentar.');
  } finally {
    clearTimeout(timeout);
  }
};
