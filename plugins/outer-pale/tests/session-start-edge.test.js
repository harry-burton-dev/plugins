// session-start.sh in the conditions its own tests don't cover: a fresh HOME with no ~/.claude in a
// multi-repository cloud start folder, and the cloud self-update picking the next version.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const hook = path.join(root, 'hooks', 'session-start.sh');
const globalPath = path.join(root, 'instructions', 'global.md');
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ss-edge-')));

// Runs the hook with a temp HOME. On a cloud run, stand-in claude and docker go first on PATH: claude
// "updates" successfully, and docker says a daemon is up, so no real dockerd or /etc is touched.
function hs({ cwd, home, pluginRoot, cloud, bin }) {
  const env = { ...process.env, HOME: home, CLAUDE_PLUGIN_ROOT: pluginRoot, CLAUDE_CODE_REMOTE: cloud ? 'true' : '' };
  if (bin) env.PATH = `${bin}:${process.env.PATH}`;
  const r = spawnSync('bash', [hook], { cwd, encoding: 'utf8', env });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}
function stubBin(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'claude'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'docker'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  return dir;
}
function pluginCopy(dir, version, globalText) {
  fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'instructions'), { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  manifest.version = version;
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'instructions', 'global.md'), globalText);
  return dir;
}

test('session-start-fresh-home-multi-repo: with no ~/.claude, in a non-git folder of repositories, it writes and shows the instructions and keeps .work/ out of each repository', () => {
  const globalSrc = fs.readFileSync(globalPath, 'utf8');
  const t = tmp();
  const home = path.join(t, 'home'); fs.mkdirSync(home);
  const parent = path.join(t, 'parent');
  for (const r of ['alpha', 'beta']) { fs.mkdirSync(path.join(parent, r), { recursive: true }); execFileSync('git', ['init', '-q', path.join(parent, r)]); }
  fs.writeFileSync(path.join(parent, 'notes.txt'), 'x');
  const { code, out, err } = hs({ cwd: parent, home, pluginRoot: root, cloud: false });
  assert.strictEqual(code, 0, err);
  const dest = path.join(home, '.claude', 'CLAUDE.md');
  assert.ok(fs.existsSync(dest), 'the global instructions were not written to a fresh HOME');
  assert.strictEqual(fs.readFileSync(dest, 'utf8'), globalSrc);
  assert.ok(out.includes(globalSrc.split('\n')[0]), `the instructions were not handed to Claude:\n${out}`);
  assert.deepStrictEqual(fs.readdirSync(path.join(home, '.claude')).filter(f => f.includes('.bak-')), [], 'a backup was made with nothing to back up');
  for (const r of ['alpha', 'beta']) {
    const ex = fs.readFileSync(path.join(parent, r, '.git', 'info', 'exclude'), 'utf8');
    assert.match(ex, /^\/\.work\/$/m, `.work/ not excluded in ${r}`);
  }
});

test('session-start-update-foreign-sibling: the self-update never takes another plugin next to outer-pale as its new version', () => {
  const t = tmp();
  const home = path.join(t, 'home'); fs.mkdirSync(home);
  const empty = path.join(t, 'empty'); fs.mkdirSync(empty);
  // A plugin run from a marketplace checkout (plugins/<name>/), not from the versioned cache.
  const ours = pluginCopy(path.join(t, 'market', 'plugins', 'outer-pale'), '1.0.0', '# outer-pale instructions\n');
  const other = path.join(t, 'market', 'plugins', 'zz-other', '.claude-plugin');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'plugin.json'), JSON.stringify({ name: 'zz-other', version: '9.9.9' }));
  const { code, out, err } = hs({ cwd: empty, home, pluginRoot: ours, cloud: true, bin: stubBin(path.join(t, 'bin')) });
  assert.strictEqual(code, 0, err);
  assert.doesNotMatch(out, /9\.9\.9/, `the update took another plugin's version:\n${out}`);
  assert.strictEqual(fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8'), '# outer-pale instructions\n',
    'the global instructions did not come from outer-pale');
});

test('session-start-update-version-sort: the self-update picks 1.10.0 over 1.9.0 and takes its instructions', () => {
  const t = tmp();
  const home = path.join(t, 'home'); fs.mkdirSync(home);
  const empty = path.join(t, 'empty'); fs.mkdirSync(empty);
  const cache = path.join(t, 'cache', 'plugins', 'outer-pale');
  const current = pluginCopy(path.join(cache, '1.9.0'), '1.9.0', '# 1.9 instructions\n');
  pluginCopy(path.join(cache, '1.10.0'), '1.10.0', '# 1.10 instructions\n');
  pluginCopy(path.join(cache, '1.2.0'), '1.2.0', '# 1.2 instructions\n');
  const { code, out, err } = hs({ cwd: empty, home, pluginRoot: current, cloud: true, bin: stubBin(path.join(t, 'bin')) });
  assert.strictEqual(code, 0, err);
  assert.match(out, /updated 1\.9\.0 → 1\.10\.0/, out);
  assert.strictEqual(fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8'), '# 1.10 instructions\n');
});
