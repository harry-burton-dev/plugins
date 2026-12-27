'use strict';
// What the harvest adds to the trace reader (one session, trace IDs, longer clips), and the harvester's write guard.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'traces.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'harvest-'));
const WINDOW = ['--since', '2026-12-19T00:00:00Z', '--until', '2026-12-20T00:00:00Z'];

async function fetchFrom(handler, args) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    seen.push(url);
    const [status, body] = handler(url);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const out = path.join(tmp(), 'turns.json');
  const env = { ...process.env, LANGFUSE_BASE_URL: `http://127.0.0.1:${server.address().port}`, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' };
  const r = await new Promise(resolve => execFile('node', [SCRIPT, 'fetch', ...WINDOW, '--out', out, ...args], { env },
    (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stderr })));
  server.close();
  assert.strictEqual(r.code, 0, r.stderr);
  return { seen, turns: JSON.parse(fs.readFileSync(out, 'utf8')) };
}
function digest(turns, ...args) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'turns.json'), JSON.stringify(turns));
  execFileSync('node', [SCRIPT, 'digest', '--in', path.join(dir, 'turns.json'), '--out', path.join(dir, 'd.md'), ...args]);
  return fs.readFileSync(path.join(dir, 'd.md'), 'utf8');
}

test('fetch --session asks for that session only, and keeps each turn\'s trace ID', async () => {
  const v2 = await fetchFrom(() => [200, { data: [{ traceId: 't1', sessionId: 's1', startTime: '2026-12-19T10:00:00Z', input: 'p', output: 'r' }], meta: {} }], ['--session', 's1']);
  assert.strictEqual(v2.seen[0].searchParams.get('sessionId'), 's1');
  assert.strictEqual(v2.turns[0].traceId, 't1');
  const old = await fetchFrom(u => u.pathname === '/api/public/traces'
    ? [200, { data: [{ id: 't2', sessionId: 's1', timestamp: '2026-12-19T10:00:00Z', input: 'p', output: 'r' }], meta: { totalPages: 1 } }] : [404, {}], ['--session', 's1']);
  assert.strictEqual(old.seen[1].searchParams.get('sessionId'), 's1');
  assert.strictEqual(old.turns[0].traceId, 't2');
});

test('fetch without --session does not filter by session', async () => {
  const r = await fetchFrom(() => [200, { data: [], meta: {} }], []);
  assert.ok(!r.seen[0].searchParams.has('sessionId'));
});

test('digest shows the trace ID, and --clip sets how much of each message is kept', () => {
  const turns = [{ traceId: 't1', sessionId: 's1', time: '2026-12-19T10:00:00Z', input: 'x'.repeat(1000), output: 'y'.repeat(3000) }];
  assert.match(digest(turns), /Trace: t1/);
  assert.ok(!digest(turns).includes('x'.repeat(401)), 'the default clip is unchanged');
  const long = digest(turns, '--clip', '2000');
  assert.ok(long.includes('x'.repeat(1000)) && long.includes('y'.repeat(2000) + '…') && !long.includes('y'.repeat(2001)));
});

test('digest leaves out the nightly dream\'s own sessions', () => {
  const d = digest([
    { sessionId: 'dream', time: '2026-12-19T03:42:00Z', input: "Nightly memory consolidation for Harry's repositories and his global memory. First run…", output: 'Done.' },
    { sessionId: 'talk', time: '2026-12-19T12:00:00Z', input: 'how did the nightly memory consolidation go?', output: 'Fine.' },
  ]);
  assert.match(d, /· talk/);
  assert.doesNotMatch(d, /· dream/);
});

test('digest rejects a --clip that is not a positive number', () => {
  assert.throws(() => digest([], '--clip', 'lots'));
});

function guard(input) {
  const env = { ...process.env, OUTERPALE_MEM_HOME: '/h/mem', OUTERPALE_MEM_GLOBAL_HOME: '/h/memg' };
  return execFileSync('node', [path.join(ROOT, 'hooks', 'mem.js'), 'guard'], { env, input: JSON.stringify({ cwd: '/work', ...input }), encoding: 'utf8' });
}
const H = 'outer-pale:harvester';

test('the harvester writes proposals to the two outboxes and nowhere else', () => {
  const w = (file_path, agent_type = H) => guard({ agent_type, tool_name: 'Write', tool_input: { file_path } });
  assert.strictEqual(w('/h/mem/outbox/a.md'), '');
  assert.strictEqual(w('/h/memg/outbox/a.md'), '');
  for (const f of ['/root/.claude/CLAUDE.md', '/h/mem/outbox/../x.md', '/h/mem/outbox', '/h/mem/outbox-2/a.md', 'a.md', '']) assert.match(w(f), /"deny"/, f);
  assert.strictEqual(w('/work/a.md', 'other'), '', 'other agents are not its business');
});

test('the harvester runs no commands and changes nothing in OneDrive', () => {
  assert.match(guard({ agent_type: H, tool_name: 'Bash', tool_input: { command: 'ls' } }), /"deny"/);
  assert.match(guard({ agent_type: H, tool_name: 'mcp__Microsoft_365__sharepoint_upload_file', tool_input: {} }), /"deny"/);
});
