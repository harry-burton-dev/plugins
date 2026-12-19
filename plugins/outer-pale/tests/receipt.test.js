// The receipt reads a session transcript and says what reached the session, against each source.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const script = path.join(__dirname, '..', 'scripts', 'receipt.js');
const globalSrc = fs.readFileSync(path.join(__dirname, '..', 'instructions', 'global.md'), 'utf8');

function sh(cwd, ...args) { return execFileSync(args[0], args.slice(1), { cwd, encoding: 'utf8' }); }
function repoWith(dir, claudeMd, commit = true) {
  fs.mkdirSync(dir, { recursive: true });
  sh(dir, 'git', 'init', '-q');
  if (claudeMd !== null) fs.writeFileSync(path.join(dir, 'CLAUDE.md'), claudeMd);
  if (commit && claudeMd !== null) { sh(dir, 'git', 'add', 'CLAUDE.md'); sh(dir, 'git', '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x'); }
  return dir;
}
function transcript(file, lines) { fs.writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n') + '\n'); return file; }
function instructions(files) { return { type: 'attachment', attachment: { type: 'instructions', files } }; }
function hookContext(event, content) { return { type: 'attachment', attachment: { type: 'hook_additional_context', hookName: event, hookEvent: event, content } }; }
function loader(agentType, text, status = 'completed') { return { type: 'user', toolUseResult: { status, agentType, handbackReport: { text } } }; }
function upload(webUrl) { return { type: 'user', message: { content: [{ type: 'tool_result', content: [{ type: 'text', text: `File uploaded.\nwebUrl: ${webUrl}` }] }] } }; }
function run(cwd, file, home) {
  const r = spawnSync('node', [script, file], { cwd, encoding: 'utf8', env: { ...process.env, HOME: home } });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('everything matched: global, project and memory all reached the session', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'rcpt-'));
  const repo = repoWith(path.join(t, 'proj'), '# proj\n- Test: `npm test`\n');
  const home = path.join(t, 'home');
  const f = transcript(path.join(t, 's.jsonl'), [
    instructions([
      { path: path.join(home, '.claude', 'CLAUDE.md'), type: 'User', content: globalSrc },
      { path: path.join(repo, 'CLAUDE.md'), type: 'Project', content: '# proj\n- Test: `npm test`\n' },
    ]),
    loader('outer-pale:loader', '## Memory for proj\n# proj memory\n\n- [A](topics/a.md) — a\n- [B](topics/b.md) — b\n\n## Recent, not yet consolidated\nNone.\n'),
    loader('outer-pale:global-loader', '## Global memory\n# Global memory\n- [P](topics/p.md) — p\n'),
    upload('https://x.sharepoint.com/personal/h/Documents/Claude/memory/proj/log/20261219T1700-x.md'),
  ]);
  const { code, out } = run(repo, f, home);
  assert.strictEqual(code, 0, out);
  assert.match(out, /✓ global instructions: loaded from .*CLAUDE\.md, same as outer-pale \S+ instructions\/global\.md/);
  assert.match(out, /✓ proj: CLAUDE\.md loaded, committed, same as HEAD/);
  assert.match(out, /✓ memory outer-pale:loader: returned 2 entries/);
  assert.match(out, /✓ memory outer-pale:global-loader: returned 1 entr/);
  assert.match(out, /memory saved this session: 1 to Claude\/memory\/proj/);
});

test('mismatches are flagged and the receipt fails', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'rcpt-'));
  const repo = repoWith(path.join(t, 'proj'), '# proj, committed\n');
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), '# proj, edited and not committed\n');
  const bare = repoWith(path.join(t, 'bare'), null);
  const home = path.join(t, 'home');
  const f = transcript(path.join(t, 's.jsonl'), [
    instructions([
      { path: path.join(home, '.claude', 'CLAUDE.md'), type: 'User', content: '# an old copy\n' },
      { path: path.join(repo, 'CLAUDE.md'), type: 'Project', content: '# proj, edited and not committed\n' },
    ]),
    loader('outer-pale:loader', 'I could not reach OneDrive.', 'failed'),
  ]);
  const { code, out } = run(repo, f, home);
  assert.strictEqual(code, 1, out);
  assert.match(out, /✗ global instructions: loaded from .*CLAUDE\.md, but it differs from outer-pale/);
  assert.match(out, /✗ proj: CLAUDE\.md loaded, but it differs from HEAD/);
  assert.match(out, /✗ memory outer-pale:loader: failed/);
  assert.match(out, /✗ memory outer-pale:global-loader: never ran/);
  assert.match(out, /memory saved this session: none/);
  // A repository with no CLAUDE.md is reported, not failed.
  const multi = run(t, f, home).out;
  assert.match(multi, /- bare: no CLAUDE\.md/);
});

test('global instructions delivered by the hook only, and a file loaded twice', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'rcpt-'));
  const repo = repoWith(path.join(t, 'proj'), globalSrc);
  const home = path.join(t, 'home');
  const f = transcript(path.join(t, 's.jsonl'), [
    hookContext('SessionStart', [`outer-pale: wrote Harry's global instructions to ~/.claude/CLAUDE.md. In case this session read the old copy, here they are:\n\n${globalSrc}\n`]),
    instructions([{ path: path.join(repo, 'CLAUDE.md'), type: 'Project', content: globalSrc }]),
  ]);
  const { out } = run(repo, f, home);
  assert.match(out, /✓ global instructions: not loaded from ~\/\.claude\/CLAUDE\.md, but the session-start hook delivered them/);
  assert.match(out, /! the same text loaded twice/);
  assert.match(out, /hooks: SessionStart: outer-pale: wrote Harry's global instructions/);
});
