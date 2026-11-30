const NETWORK_REGISTER_URL = 'https://network.slipmeter.app/api/download/register';
const MAX_BODY_BYTES = 16 * 1024;

function reply(response, status, payload) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  return response.status(status).json(payload);
}

function clean(value, maximum) {
  return String(value || '').trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, maximum);
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

module.exports = async function downloadRegister(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return reply(response, 405, { error: 'Method not allowed.' });
  }

  const contentLength = Number(request.headers['content-length'] || 0);
  if (contentLength > MAX_BODY_BYTES) return reply(response, 413, { error: 'Request is too large.' });

  const body = request.body && typeof request.body === 'object' ? request.body : {};
  const name = clean(body.name, 160);
  const email = clean(body.email, 254).toLowerCase();
  if (!name || !validEmail(email)) return reply(response, 400, { error: 'Name and a valid email address are required.' });

  try {
    const upstream = await fetch(NETWORK_REGISTER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, source: 'slipmeter.app' }),
      signal: AbortSignal.timeout(15000)
    });
    const payload = await upstream.json().catch(() => ({}));
    const downloadUrl = String(payload.downloadUrl || '');
    let trustedDownload = '';
    try {
      const parsed = new URL(downloadUrl);
      if (parsed.protocol === 'https:' && parsed.hostname === 'network.slipmeter.app' && parsed.pathname.startsWith('/api/download/') && !parsed.username && !parsed.password) {
        trustedDownload = parsed.toString();
      }
    } catch {
      trustedDownload = '';
    }
    if (!upstream.ok || !trustedDownload) {
      return reply(response, upstream.ok ? 502 : upstream.status, { error: clean(payload.error, 240) || 'Secure download preparation failed.' });
    }
    return reply(response, 200, {
      downloadUrl: trustedDownload,
      message: clean(payload.message, 240) || 'Registration complete. Your secure download is ready.'
    });
  } catch {
    return reply(response, 503, { error: 'Secure download preparation is temporarily unavailable.' });
  }
};
