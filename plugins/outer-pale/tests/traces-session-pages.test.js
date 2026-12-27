'use strict';
// fetch --session keeps its filter on every page, and an empty session ID never widens to every session.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'traces.js');
if (!fs.existsSync(SCRIPT)) process.exit(77);

async function fetchFrom(handler, session) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    seen.push(url);
    const [status, body] = handler(url);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'traces-')), 'turns.json');
  const env = { ...process.env, LANGFUSE_BASE_URL: `http://127.0.0.1:${server.address().port}`, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' };
  const args = [SCRIPT, 'fetch', '--since', '2026-12-19T00:00:00Z', '--until', '2026-12-20T00:00:00Z', '--out', out, '--session', session];
  const code = await new Promise(resolve => execFile('node', args, { env }, err => resolve(err ? err.code : 0)));
  server.close();
  return { code, seen, out };
}

test('every page asks for the session, on v2 and on the older endpoint', async () => {
  const id = 'a b&c=1';
  const v2 = await fetchFrom(u => [200, { data: [{ traceId: 't', sessionId: id }], meta: u.searchParams.get('cursor') ? {} : { cursor: 'next' } }], id);
  assert.strictEqual(v2.code, 0);
  assert.deepStrictEqual(v2.seen.map(u => u.searchParams.get('sessionId')), [id, id]);
  const old = await fetchFrom(u => u.pathname === '/api/public/traces'
    ? [200, { data: [{ id: `t${u.searchParams.get('page')}`, sessionId: id }], meta: { totalPages: 2 } }] : [404, {}], id);
  assert.strictEqual(old.code, 0);
  const pages = old.seen.filter(u => u.pathname === '/api/public/traces');
  assert.deepStrictEqual(pages.map(u => u.searchParams.get('sessionId')), [id, id]);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(old.out, 'utf8')).map(t => t.traceId), ['t1', 't2']);
});

test('an empty --session is an error, not a fetch of every session', async () => {
  const r = await fetchFrom(() => [200, { data: [{ traceId: 't', sessionId: 'someone-else' }], meta: {} }], '');
  assert.notStrictEqual(r.code, 0);
  assert.ok(!fs.existsSync(r.out));
});
