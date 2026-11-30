const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const help = fs.readFileSync(path.join(root, 'help-chat.v3.js'), 'utf8');
const handler = require(path.join(root, 'api/download-register.js'));

function responseRecorder() {
  return {
    headers: {},
    statusCode: 200,
    payload: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(value) { this.statusCode = value; return this; },
    json(value) { this.payload = value; return this; }
  };
}

test('public form and scripts avoid DeCloak high-risk patterns', () => {
  assert.match(html, /action="\/api\/download-register"/);
  assert.doesNotMatch(html, /action="https:\/\//);
  assert.match(html, /src="\/site\.v2\.js"/);
  assert.match(html, /src="\/help-chat\.v3\.js"/);
  assert.doesNotMatch(html, /\.js\?v=/);
  assert.doesNotMatch(help, /\.innerHTML\s*=/);
});

test('download proxy rejects unsupported methods and malformed identity', async () => {
  const methodResponse = responseRecorder();
  await handler({ method: 'GET', headers: {}, body: {} }, methodResponse);
  assert.equal(methodResponse.statusCode, 405);
  assert.equal(methodResponse.headers.allow, 'POST');

  const invalidResponse = responseRecorder();
  await handler({ method: 'POST', headers: {}, body: { name: '', email: 'invalid' } }, invalidResponse);
  assert.equal(invalidResponse.statusCode, 400);
});

test('download proxy forwards only validated fields and trusted installer links', async () => {
  const originalFetch = global.fetch;
  let forwarded;
  global.fetch = async (url, options) => {
    forwarded = { url, options };
    return {
      ok: true,
      status: 201,
      async json() {
        return { downloadUrl: 'https://network.slipmeter.app/api/download/token-123', message: 'Ready.' };
      }
    };
  };
  try {
    const response = responseRecorder();
    await handler({
      method: 'POST',
      headers: { 'content-length': '100' },
      body: { name: '  Jane Smith  ', email: 'JANE@EXAMPLE.COM', source: 'untrusted-source', extra: 'discard me' }
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.payload.downloadUrl, 'https://network.slipmeter.app/api/download/token-123');
    assert.equal(forwarded.url, 'https://network.slipmeter.app/api/download/register');
    assert.deepEqual(JSON.parse(forwarded.options.body), {
      name: 'Jane Smith',
      email: 'jane@example.com',
      source: 'slipmeter.app'
    });
  } finally {
    global.fetch = originalFetch;
  }
});

test('download proxy does not relay an untrusted download URL', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 201,
    async json() { return { downloadUrl: 'https://evil.example/installer.dmg' }; }
  });
  try {
    const response = responseRecorder();
    await handler({ method: 'POST', headers: {}, body: { name: 'Jane Smith', email: 'jane@example.com' } }, response);
    assert.equal(response.statusCode, 502);
    assert.equal(response.payload.downloadUrl, undefined);
  } finally {
    global.fetch = originalFetch;
  }
});
