'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'nightly.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'palatine-'));

// Run the script as the nightly skill does, against a stand-in Langfuse on localhost.
function run(args, base) {
  const env = { ...process.env, LANGFUSE_BASE_URL: base || '', NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' };
  delete env.LANGFUSE_PUBLIC_KEY; delete env.LANGFUSE_SECRET_KEY;
  return new Promise(resolve => execFile('node', [SCRIPT, ...args], { env }, (err, stdout, stderr) =>
    resolve({ code: err ? err.code : 0, stdout, stderr })));
}
function langfuse(handler) {
  return new Promise(resolve => {
    const seen = [];
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      seen.push(url);
      const [status, body] = handler(url);
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
    server.listen(0, '127.0.0.1', () => resolve({ base: `http://127.0.0.1:${server.address().port}`, seen, close: () => server.close() }));
  });
}
const turn = (sessionId, time, prompt, reply, project = 'outer-office') => ({
  sessionId, startTime: time, input: { role: 'user', content: prompt }, output: { role: 'assistant', content: reply },
  metadata: { project, git_branch: 'main' },
});

test('fetch reads every page of root observations from the v2 endpoint', async () => {
  const lf = await langfuse(url => url.searchParams.get('cursor')
    ? [200, { data: [turn('s1', '2026-12-19T10:05:00Z', 'second', 'b')], meta: {} }]
    : [200, { data: [turn('s1', '2026-12-19T10:00:00Z', 'first', 'a')], meta: { cursor: 'next' } }]);
  const out = path.join(tmp(), 'turns.json');
  const r = await run(['fetch', '--since', '2026-12-19T00:00:00Z', '--until', '2026-12-20T00:00:00Z', '--out', out], lf.base);
  lf.close();
  assert.strictEqual(r.code, 0, r.stderr);
  const turns = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepStrictEqual(turns.map(t => t.input.content), ['first', 'second']);
  const q = lf.seen[0];
  assert.strictEqual(q.pathname, '/api/public/v2/observations');
  assert.strictEqual(q.searchParams.get('fromStartTime'), '2026-12-19T00:00:00Z');
  assert.strictEqual(q.searchParams.get('toStartTime'), '2026-12-20T00:00:00Z');
  assert.strictEqual(q.searchParams.get('isRootObservation'), 'true');
});

test('fetch falls back to the traces endpoint on a server without v2', async () => {
  const lf = await langfuse(url => url.pathname === '/api/public/traces'
    ? [200, { data: [{ sessionId: 's1', timestamp: `2026-12-19T1${url.searchParams.get('page')}:00:00Z`, input: 'p', output: 'r' }], meta: { totalPages: 2 } }]
    : [404, { message: 'not found' }]);
  const out = path.join(tmp(), 'turns.json');
  const r = await run(['fetch', '--since', '2026-12-19T00:00:00Z', '--until', '2026-12-20T00:00:00Z', '--out', out], lf.base);
  lf.close();
  assert.strictEqual(r.code, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(out, 'utf8')).map(t => t.time), ['2026-12-19T11:00:00Z', '2026-12-19T12:00:00Z']);
  assert.ok(lf.seen.some(u => u.pathname === '/api/public/traces' && u.searchParams.get('fromTimestamp') === '2026-12-19T00:00:00Z'));
});

test('fetch exits 3 and writes nothing when Langfuse does not answer', async () => {
  const lf = await langfuse(() => [502, 'upstream request failed']);
  const out = path.join(tmp(), 'turns.json');
  const r = await run(['fetch', '--since', '2026-12-19T00:00:00Z', '--until', '2026-12-20T00:00:00Z', '--out', out], lf.base);
  lf.close();
  assert.strictEqual(r.code, 3);
  assert.match(r.stderr, /unreachable.*502/);
  assert.ok(!fs.existsSync(out));
});

test('digest groups turns by session, oldest first, and leaves out machine prompts and nightly runs', async () => {
  const dir = tmp();
  const turns = [
    { ...turn('s1', '2026-12-19T10:05:00Z', 'merge it', 'Merged.'), time: '2026-12-19T10:05:00Z' },
    { ...turn('s1', '2026-12-19T10:00:00Z', 'design the diary sync', 'Here is a plan.'), time: '2026-12-19T10:00:00Z' },
    { ...turn('s1', '2026-12-19T10:03:00Z', '<task-notification>agent done</task-notification>', 'Noted.'), time: '2026-12-19T10:03:00Z' },
    { ...turn('s2', '2026-12-19T11:00:00Z', 'add a tab', 'Added.', 'quest-map'), time: '2026-12-19T11:00:00Z' },
    { ...turn('s3', '2026-12-19T02:00:00Z', 'palatine-nightly: run the review', 'Filed.', 'none'), time: '2026-12-19T02:00:00Z' },
  ];
  fs.writeFileSync(path.join(dir, 'turns.json'), JSON.stringify(turns));
  const r = await run(['digest', '--in', path.join(dir, 'turns.json'), '--out', path.join(dir, 'digests.md')]);
  assert.strictEqual(r.code, 0, r.stderr);
  assert.match(r.stdout, /2 sessions, 3 turns/);
  const d = fs.readFileSync(path.join(dir, 'digests.md'), 'utf8');
  assert.match(d, /## outer-office · s1/);
  assert.match(d, /## quest-map · s2/);
  assert.ok(d.indexOf('design the diary sync') < d.indexOf('merge it'), 'oldest turn first');
  assert.doesNotMatch(d, /task-notification|palatine-nightly/);
});

test('digest reads content blocks and JSON strings, and clips long text', async () => {
  const dir = tmp();
  const long = 'x'.repeat(2000);
  const turns = [
    { sessionId: 's1', time: '2026-12-19T10:00:00Z', input: JSON.stringify({ role: 'user', content: [{ type: 'text', text: 'from blocks' }] }), output: { role: 'assistant', content: long }, metadata: JSON.stringify({ project: 'chassis' }) },
  ];
  fs.writeFileSync(path.join(dir, 'turns.json'), JSON.stringify(turns));
  const r = await run(['digest', '--in', path.join(dir, 'turns.json'), '--out', path.join(dir, 'digests.md')]);
  assert.strictEqual(r.code, 0, r.stderr);
  const d = fs.readFileSync(path.join(dir, 'digests.md'), 'utf8');
  assert.match(d, /## chassis · s1/);
  assert.match(d, /Harry: from blocks/);
  assert.ok(!d.includes(long) && d.includes('…'), 'long reply clipped');
});
