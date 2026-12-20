'use strict';
// Claude Code writes commits and PRs as -m "$(cat <<'EOF' ... EOF)": naming the outbox there reads nothing.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');

const HOOK = path.join(__dirname, '..', 'hooks', 'magister.js');
const bash = command => execFileSync('node', [HOOK, 'guard'], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: '/repo' }), encoding: 'utf8' });
const denied = out => out.includes('"permissionDecision":"deny"');

test("Claude Code's heredoc commit and PR forms that name the outbox are allowed", () => {
  const commit = "git add -A && git commit -m \"$(cat <<'EOF'\npalatine 0.5.0: findings still go to ~/.magister/outbox\n\nCo-Authored-By: Claude <noreply@anthropic.com>\nEOF\n)\"";
  assert.ok(!denied(bash(commit)), commit);
  const pr = "gh pr create --title \"palatine: keep ~/.magister/outbox\" --body \"$(cat <<'EOF'\n## Summary\n- The outbox stays ~/.magister/outbox/.\nEOF\n)\"";
  assert.ok(!denied(bash(pr)), pr);
});
