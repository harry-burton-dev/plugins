'use strict';
// The write guard as Claude Code runs it: every PreToolUse hook that hooks.json matches, with the default outboxes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
if (!fs.existsSync(path.join(ROOT, 'agents', 'harvester.md'))) process.exit(77);
const HOOKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks.PreToolUse;

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harvester-home-'));
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'harvester-cwd-'));   // not a git repository, as in a cloud session
const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PLUGIN_ROOT: ROOT };
delete env.OUTERPALE_MEM_HOME; delete env.OUTERPALE_MEM_GLOBAL_HOME;

function denied(agent_type, tool_name, tool_input) {
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', cwd, agent_type, tool_name, tool_input });
  const guards = HOOKS.filter(h => new RegExp(`^(?:${h.matcher})$`).test(tool_name)).flatMap(h => h.hooks).filter(h => / guard$/.test(h.command));
  assert.ok(guards.length, `a guard runs on ${tool_name}`);
  return guards.some(h => /"permissionDecision":"deny"/.test(execFileSync('bash', ['-c', h.command], { env, cwd, input, encoding: 'utf8' })));
}
const REPO = path.join(home, '.outerpale-mem', 'outbox', 'a.md');
const GLOBAL = path.join(home, '.outerpale-mem-global', 'outbox', 'a.md');

test('with no settings, the harvester can write to both default outboxes and not beside or below them', () => {
  const write = file_path => denied('outer-pale:harvester', 'Write', { file_path, content: 'x' });
  assert.strictEqual(write(REPO), false);
  assert.strictEqual(write(GLOBAL), false);
  for (const f of [
    path.join(home, '.outerpale-mem', 'a.md'),
    path.join(home, '.outerpale-mem', 'outbox', 'sub', 'a.md'),
    path.join(home, '.outerpale-mem-global', 'reviewed', 's'),
    `${home}/.outerpale-mem/outbox/../../.claude/settings.json`,
    path.join(cwd, 'outbox', 'a.md'),
  ]) assert.strictEqual(write(f), true, f);
});

test('only Write is allowed there, and the loader gains nothing', () => {
  for (const tool of ['Edit', 'MultiEdit']) assert.strictEqual(denied('outer-pale:harvester', tool, { file_path: REPO }), true, tool);
  assert.strictEqual(denied('outer-pale:harvester', 'NotebookEdit', { notebook_path: REPO }), true);
  assert.strictEqual(denied('outer-pale:loader', 'Write', { file_path: REPO }), true);
  assert.strictEqual(denied('outer-pale:loader', 'Write', { file_path: GLOBAL }), true);
  assert.strictEqual(denied(undefined, 'Write', { file_path: path.join(cwd, 'a.md') }), false, 'the main session is unaffected');
});
