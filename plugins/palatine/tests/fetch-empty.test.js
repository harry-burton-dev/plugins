'use strict';
// A quiet day is not an outage: an empty window is exit 0 with an empty list, and digests to 0 sessions.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'nightly.js');
if (!fs.existsSync(SCRIPT)) process.exit(77);

function run(args, base) {
  const env = { ...process.env, LANGFUSE_BASE_URL: base, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' };
  delete env.LANGFUSE_PUBLIC_KEY; delete env.LANGFUSE_SECRET_KEY;
  return new Promise(resolve => execFile('node', [SCRIPT, ...args], { env }, (err, stdout, stderr) =>
    resolve({ code: err ? err.code : 0, stdout, stderr })));
}

test('an empty window fetches [] with exit 0 and digests to 0 sessions', async () => {
  const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [], meta: {} })); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palatine-'));
  const turns = path.join(dir, 'turns.json');
  const r = await run(['fetch', '--since', '2026-12-19T00:00:00Z', '--until', '2026-12-20T00:00:00Z', '--out', turns], `http://127.0.0.1:${server.address().port}`);
  server.close();
  assert.strictEqual(r.code, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(turns, 'utf8')), []);
  const d = await run(['digest', '--in', turns, '--out', path.join(dir, 'digests.md')], '');
  assert.strictEqual(d.code, 0, d.stderr);
  assert.match(d.stdout, /^0 sessions, 0 turns/);
});
