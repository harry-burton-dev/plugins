'use strict';
// Only a heredoc's body is passed along; the rest of the line that opens it is a real command.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');

const HOOK = path.join(__dirname, '..', 'hooks', 'magister.js');
const bash = command => execFileSync('node', [HOOK, 'guard'], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: '/repo' }), encoding: 'utf8' });
const denied = out => out.includes('"permissionDecision":"deny"');

test('a read on the same line that opens a heredoc is still denied', () => {
  assert.ok(denied(bash("cat > /tmp/x <<'EOF' && cat ~/.magister/outbox/a.md\nhello\nEOF")));
  assert.ok(denied(bash("git commit -F - <<'EOF'; cp ~/.magister/outbox/a.md /tmp/\nmsg\nEOF")));
});
