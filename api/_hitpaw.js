const BASE = 'https://api-base.hitpaw.com';

function getApiKey() {
  const key = process.env.HITPAW_API_KEY;
  if (!key) throw new Error('API HitPaw belum dikonfigurasi di Vercel (HITPAW_API_KEY).');
  return key;
}
function unwrap(payload) {
  return payload && payload.data ? payload.data : payload || {};
}
async function hitpawPost(path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { Apikey: getApiKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || data.error || `HitPaw API error (${response.status})`);
  }
  return data;
}
module.exports = { BASE, getApiKey, unwrap, hitpawPost };
