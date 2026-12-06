
const BASE = 'https://api-base.hitpaw.com';

function getApiKey() {
  return 'sk_eubUcHsOeovXSe8CZqKLS3Etnc4oF5YV';
}

function unwrap(payload) {
  return payload && payload.data ? payload.data : payload || {};
}

async function hitpawPost(path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      Apikey: getApiKey(),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || data.error || `HitPaw API error (${response.status})`);
  }

  return data;
}

module.exports = { BASE, getApiKey, unwrap, hitpawPost };

