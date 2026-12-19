// The receipt, in the conditions its own tests don't cover: a multi-repository cloud session, where a
// repository's CLAUDE.md loads after the first instructions attachment, and finding the transcript
// with no argument.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const script = path.join(__dirname, '..', 'scripts', 'receipt.js');
const globalPath = path.join(__dirname, '..', 'instructions', 'global.md');

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rcpt-edge-')));
function sh(cwd, ...args) { return execFileSync(args[0], args.slice(1), { cwd, encoding: 'utf8' }); }
function repoWith(dir, claudeMd) {
  fs.mkdirSync(dir, { recursive: true });
  sh(dir, 'git', 'init', '-q');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), claudeMd);
  sh(dir, 'git', 'add', 'CLAUDE.md');
  sh(dir, 'git', '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x');
  return dir;
}
function writeTranscript(file, lines) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n') + '\n'); return file; }
const instructions = files => ({ type: 'attachment', attachment: { type: 'instructions', files } });
const loader = (agentType, text) => ({ type: 'user', toolUseResult: { status: 'completed', agentType, handbackReport: { text } } });
function run(cwd, args, home, extraEnv = {}) {
  const env = { ...process.env, HOME: home, ...extraEnv };
  delete env.CLAUDE_CODE_SESSION_ID;
  Object.assign(env, extraEnv);
  const r = spawnSync('node', [script, ...args], { cwd, encoding: 'utf8', env });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

test('receipt-late-instructions: a repository CLAUDE.md that loads after the first instructions attachment counts as loaded', () => {
  const globalSrc = fs.readFileSync(globalPath, 'utf8');
  const t = tmp();
  const home = path.join(t, 'home'); fs.mkdirSync(home);
  // A cloud session with several repositories starts in their non-git parent folder.
  const parent = path.join(t, 'parent');
  const body = '# alpha\n- Test: `make test`\n';
  const repo = repoWith(path.join(parent, 'alpha'), body);
  const f = writeTranscript(path.join(t, 's.jsonl'), [
    instructions([{ path: path.join(home, '.claude', 'CLAUDE.md'), type: 'User', content: globalSrc }]),
    loader('outer-pale:loader', '## Memory for alpha\n- [A](topics/a.md) - a\n'),
    loader('outer-pale:global-loader', '## Global memory\n- [P](topics/p.md) - p\n'),
    { type: 'user', message: { content: 'look at alpha' } },
    // Claude Code loads a subfolder's CLAUDE.md once the session works in it: a later attachment.
    instructions([{ path: path.join(repo, 'CLAUDE.md'), type: 'Project', content: body }]),
  ]);
  const { code, out } = run(parent, [f], home);
  assert.match(out, /✓ alpha: CLAUDE\.md loaded, committed, same as HEAD/, out);
  assert.doesNotMatch(out, /✗/, out);
  assert.strictEqual(code, 0, out);
});

test('receipt-transcript-selection: with no argument it reads this session\'s transcript, else the newest session', () => {
  const t = tmp();
  const home = path.join(t, 'home');
  const projects = path.join(home, '.claude', 'projects');
  const sid = '11111111-2222-3333-4444-555555555555';
  const own = writeTranscript(path.join(projects, '-work-a', `${sid}.jsonl`), [{ type: 'user', message: { content: 'hi' } }]);
  const other = writeTranscript(path.join(projects, '-work-b', 'aaaaaaaa-0000-0000-0000-000000000000.jsonl'), [{ type: 'user', message: { content: 'other' } }]);
  // A subagent's transcript sits in a folder under the session's; it is not a session.
  const sub = writeTranscript(path.join(projects, '-work-a', sid, 'subagents', 'agent-x.jsonl'), [{ type: 'user', message: { content: 'sub' } }]);
  const now = Date.now() / 1000;
  fs.utimesSync(own, now - 3600, now - 3600);
  fs.utimesSync(other, now - 60, now - 60);
  fs.utimesSync(sub, now, now);
  const empty = path.join(t, 'empty'); fs.mkdirSync(empty);

  const mine = run(empty, [], home, { CLAUDE_CODE_SESSION_ID: sid });
  assert.ok(mine.out.includes(`receipt for ${own}`), `expected the session's own transcript ${own}:\n${mine.out}`);

  const newest = run(empty, [], home);
  assert.ok(newest.out.includes(`receipt for ${other}`), `expected the newest session transcript ${other}:\n${newest.out}`);
});
