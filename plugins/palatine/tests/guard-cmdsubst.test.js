'use strict';
// A quoted argument or unquoted heredoc that runs a command substitution still reads: stripping it must not hide the read.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');

const HOOK = path.join(__dirname, '..', 'hooks', 'magister.js');
const bash = command => execFileSync('node', [HOOK, 'guard'], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: '/repo' }), encoding: 'utf8' });
const denied = out => out.includes('"permissionDecision":"deny"');

test('a read inside $(...) in a PR body, commit message or unquoted heredoc is still denied', () => {
  assert.ok(denied(bash('gh pr create --title "x" --body "$(cat ~/.magister/outbox/a.md)"')), '--body "$(cat ...)"');
  assert.ok(denied(bash('git commit -m "$(cat $HOME/.magister/outbox/a.md)"')), '-m "$(cat ...)"');
  assert.ok(denied(bash('gh issue create --title t --body "`cat ~/.magister/outbox/a.md`"')), 'backticks in --body');
  assert.ok(denied(bash('cat > /tmp/x <<EOF\n$(cat ~/.magister/outbox/a.md)\nEOF')), 'unquoted heredoc expands $(...)');
});
