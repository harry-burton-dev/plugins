'use strict';
// With LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY set, every request signs in with Basic auth.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'nightly.js');
if (!fs.existsSync(SCRIPT)) process.exit(77);

test('fetch sends the keys as Basic auth on every page', async () => {
  const auths = [];
  const server = http.createServer((req, res) => {
    auths.push(req.headers.authorization);
    const cursor = new URL(req.url, 'http://x').searchParams.get('cursor');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(cursor ? { data: [], meta: {} } : { data: [], meta: { cursor: 'next' } }));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'palatine-')), 'turns.json');
  const env = { ...process.env, LANGFUSE_BASE_URL: `http://127.0.0.1:${server.address().port}`, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1',
    LANGFUSE_PUBLIC_KEY: 'pk-lf-test', LANGFUSE_SECRET_KEY: 'sk-lf-secret' };
  const r = await new Promise(resolve => execFile('node', [SCRIPT, 'fetch', '--since', '2026-12-19T00:00:00Z', '--until', '2026-12-20T00:00:00Z', '--out', out], { env },
    (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stderr })));
  server.close();
  assert.strictEqual(r.code, 0, r.stderr);
  const want = 'Basic ' + Buffer.from('pk-lf-test:sk-lf-secret').toString('base64');
  assert.strictEqual(auths.length, 2);
  assert.deepStrictEqual(auths, [want, want]);
});
