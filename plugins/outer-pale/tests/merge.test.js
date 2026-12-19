// The merge of outerpale-startup, outerpale-mem, outerpale-mem-global and outerpale-devops into one
// plugin: every hook of the four still runs where it did, once; every outer-pale:<name> reference
// resolves; the marketplace and the README's setup script name real plugins.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const repo = path.join(root, '..', '..');

// What runs for an event (and a tool name, for tool events), as "node hooks/mem.js guard" strings.
function runs(hooks, event, tool) {
  const out = [];
  for (const group of hooks[event] || []) {
    if (tool !== undefined && group.matcher && !new RegExp(`^(?:${group.matcher})$`).test(tool)) continue;
    for (const h of group.hooks) {
      out.push([h.command, ...(h.args || [])].join(' ').replace(/"/g, '').replace(/\$\{CLAUDE_PLUGIN_ROOT\}\//g, '').replace(/\s+/g, ' ').trim());
    }
  }
  return out;
}

test('merge-hooks-routing: hooks.json runs each of the four plugins\' hooks where they ran before, exactly once', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8')).hooks;
  const want = (event, tool, cmds) => {
    const got = runs(hooks, event, tool);
    for (const c of cmds) {
      assert.strictEqual(got.filter(g => g === c).length, 1, `${event}${tool ? ` ${tool}` : ''}: expected "${c}" once, got ${JSON.stringify(got)}`);
    }
    for (const g of got) assert.strictEqual(got.filter(x => x === g).length, 1, `${event}${tool ? ` ${tool}` : ''}: "${g}" runs more than once`);
  };
  want('SessionStart', undefined, ['bash hooks/session-start.sh', 'bash hooks/packages-login.sh', 'node hooks/mem.js session-start', 'node hooks/memg.js session-start', 'node hooks/run.js session-start']);
  want('UserPromptSubmit', undefined, ['node hooks/suggest.js prompt', 'node hooks/run.js prompt-submit']);
  // The memory loaders may not write: every write tool goes past both guards.
  const writes = ['Bash', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit',
    ...['upload_file', 'update_file', 'delete_item', 'move_item', 'rename_item', 'copy_item', 'create_folder'].map(t => `mcp__Microsoft_365__sharepoint_${t}`)];
  for (const t of writes) want('PreToolUse', t, ['node hooks/mem.js guard', 'node hooks/memg.js guard']);
  want('PreToolUse', 'Bash', ['node hooks/run.js pre-tool']);
  want('PreToolUse', 'mcp__github__create_pull_request', ['node hooks/run.js pre-tool']);
  assert.deepStrictEqual(runs(hooks, 'PreToolUse', 'Read'), [], 'Read should run no PreToolUse hook');
  want('PostToolUse', 'Bash', ['node hooks/suggest.js bash']);
  want('PostToolUse', 'mcp__Microsoft_365__sharepoint_upload_file', ['node hooks/mem.js uploaded', 'node hooks/memg.js uploaded']);
  want('PostToolUse', 'Artifact', ['node hooks/run.js post-tool']);
  want('Stop', undefined, ['node hooks/mem.js stop', 'node hooks/memg.js stop']);
  // Every script a hook names is in the plugin.
  for (const ev of Object.keys(hooks)) {
    for (const c of runs(hooks, ev)) {
      const script = c.split(' ')[1];
      assert.ok(fs.existsSync(path.join(root, script)), `${ev}: ${script} is missing`);
    }
  }
});

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === '.git' ? [] : walk(p);
    return /\.(md|js|json|sh)$/.test(e.name) ? [p] : [];
  });
}
const frontName = file => ((fs.readFileSync(file, 'utf8').match(/^name:\s*(\S+)\s*$/m) || [])[1]);

test('merge-cross-references: no reference to the old plugin namespaces, and every outer-pale:<name> is a skill or agent of the plugin', () => {
  const skillsDir = path.join(root, 'skills'), agentsDir = path.join(root, 'agents');
  const skills = fs.readdirSync(skillsDir).filter(d => fs.existsSync(path.join(skillsDir, d, 'SKILL.md')));
  const agents = fs.readdirSync(agentsDir).filter(f => f.endsWith('.md')).map(f => f.replace(/\.md$/, ''));
  for (const s of skills) assert.strictEqual(frontName(path.join(skillsDir, s, 'SKILL.md')), s, `skills/${s} has a different name:`);
  for (const a of agents) assert.strictEqual(frontName(path.join(agentsDir, `${a}.md`)), a, `agents/${a}.md has a different name:`);
  const known = new Set([...skills, ...agents]);
  const files = [...walk(root).filter(f => !f.startsWith(path.join(root, 'tests') + path.sep)), path.join(repo, 'README.md')];
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    const rel = path.relative(repo, f);
    const stale = text.match(/\bouterpale-(?:startup|mem-global|mem|devops):[a-z][\w-]*/g);
    assert.strictEqual(stale, null, `${rel} still names ${stale}`);
    for (const m of text.matchAll(/\bouter-pale:([a-z][a-z0-9-]*)/g)) {
      assert.ok(known.has(m[1]), `${rel} names outer-pale:${m[1]}, which is no skill or agent of outer-pale`);
    }
  }
  // The memory loaders the hooks ask for are the ones the receipt looks for, and both exist.
  assert.ok(known.has('loader') && known.has('global-loader'));
  const receipt = fs.readFileSync(path.join(root, 'scripts', 'receipt.js'), 'utf8');
  for (const n of ['outer-pale:loader', 'outer-pale:global-loader']) assert.ok(receipt.includes(`'${n}'`), `receipt.js does not look for ${n}`);
  assert.match(fs.readFileSync(path.join(root, 'hooks', 'mem.js'), 'utf8'), /const LOADER = 'outer-pale:loader'/);
  assert.match(fs.readFileSync(path.join(root, 'hooks', 'memg.js'), 'utf8'), /const LOADER = 'outer-pale:global-loader'/);
});

test('merge-marketplace: outer-pale replaces the merged plugins, every listed plugin is real, and the setup script installs only listed plugins', () => {
  const market = JSON.parse(fs.readFileSync(path.join(repo, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const names = market.plugins.map(p => p.name);
  assert.strictEqual(new Set(names).size, names.length, `duplicate names: ${names}`);
  assert.ok(names.includes('outer-pale'));
  for (const old of ['outerpale-startup', 'outerpale-mem', 'outerpale-mem-global', 'outerpale-devops']) {
    assert.ok(!names.includes(old), `${old} is still in the marketplace`);
    assert.ok(!fs.existsSync(path.join(repo, 'plugins', old)), `plugins/${old} is still there`);
  }
  for (const p of market.plugins) {
    if (typeof p.source === 'string') {
      const manifest = path.join(repo, p.source, '.claude-plugin', 'plugin.json');
      assert.ok(fs.existsSync(manifest), `${p.name}: ${p.source} has no plugin.json`);
      assert.strictEqual(JSON.parse(fs.readFileSync(manifest, 'utf8')).name, p.name, `${p.source}'s plugin.json names another plugin`);
    } else {
      assert.match(String(p.source.sha || ''), /^[0-9a-f]{40}$/, `${p.name} is not pinned to a full commit`);
    }
  }
  // Every folder under plugins/ is listed.
  const listed = new Set(market.plugins.filter(p => typeof p.source === 'string').map(p => path.resolve(repo, p.source)));
  for (const d of fs.readdirSync(path.join(repo, 'plugins'))) {
    if (fs.statSync(path.join(repo, 'plugins', d)).isDirectory()) assert.ok(listed.has(path.join(repo, 'plugins', d)), `plugins/${d} is not in the marketplace`);
  }
  // The README's cloud setup script installs plugins by name from this marketplace.
  const readme = fs.readFileSync(path.join(repo, 'README.md'), 'utf8');
  const loop = readme.match(/for p in ([^;]+); do\s*\n\s*claude plugin install "\$p@plugins"/);
  assert.ok(loop, 'the README has no setup script installing from @plugins');
  const installs = loop[1].trim().split(/\s+/);
  assert.ok(installs.includes('outer-pale'), 'the setup script does not install outer-pale');
  for (const n of installs) assert.ok(names.includes(n), `the setup script installs ${n}, which the marketplace doesn't list`);
});
