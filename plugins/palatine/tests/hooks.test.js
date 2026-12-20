'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');

const HOOK = path.join(__dirname, '..', 'hooks', 'magister.js');
const hook = (mode, input) => execFileSync('node', [HOOK, mode], { input: JSON.stringify(input), encoding: 'utf8' });
const bash = command => hook('guard', { tool_name: 'Bash', tool_input: { command }, cwd: '/repo' });
const denied = out => out.includes('"permissionDecision":"deny"');

test('prompts no longer launch Magister', () => {
  assert.strictEqual(hook('prompt', { prompt: 'design the diary sync' }), '');
});

test('the session still cannot read the outbox from the shell', () => {
  assert.ok(denied(bash('cat ~/.magister/outbox/2026-12-19-x.md')));
  assert.ok(denied(bash('ls $HOME/.magister/outbox')));
});

test('a commit message or heredoc that only names the outbox is allowed', () => {
  assert.ok(!denied(bash("git commit -q -F - <<'EOF'\nThe outbox stays ~/.magister/outbox/.\nEOF\ngit log -1")));
  assert.ok(!denied(bash('git commit -m "findings still go to ~/.magister/outbox"')));
  assert.ok(!denied(bash("gh api repos/o/r/pulls -f title=x -f body='mentions ~/.magister/outbox'")));
});

test('a heredoc does not hide a read that follows it', () => {
  assert.ok(denied(bash("cat > /tmp/x <<'EOF'\nhello\nEOF\ncat ~/.magister/outbox/a.md")));
});

test('Magister itself still runs no shell', () => {
  assert.ok(denied(hook('guard', { agent_type: 'palatine:magister', tool_name: 'Bash', tool_input: { command: 'ls' } })));
});
