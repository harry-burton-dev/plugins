'use strict';
// The server offline (nothing listening) is "unreachable": exit 3, no turns file, so the window stays open.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { execFile } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'nightly.js');
if (!fs.existsSync(SCRIPT)) process.exit(77);

test('fetch exits 3 and writes nothing when nothing is listening', async () => {
  const srv = net.createServer();
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  await new Promise(r => srv.close(r));
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'palatine-')), 'turns.json');
  const env = { ...process.env, LANGFUSE_BASE_URL: `http://127.0.0.1:${port}`, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' };
  delete env.LANGFUSE_PUBLIC_KEY; delete env.LANGFUSE_SECRET_KEY;
  const r = await new Promise(resolve => execFile('node', [SCRIPT, 'fetch', '--since', '2026-12-19T00:00:00Z', '--until', '2026-12-20T00:00:00Z', '--out', out], { env },
    (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stderr })));
  assert.strictEqual(r.code, 3, r.stderr);
  assert.match(r.stderr, /unreachable/);
  assert.ok(!fs.existsSync(out));
});
