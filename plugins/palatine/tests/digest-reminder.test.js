'use strict';
// Claude Code attaches <system-reminder> blocks to the person's own prompts; such a turn is still Harry's.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'nightly.js');
if (!fs.existsSync(SCRIPT)) process.exit(77);

test('a typed prompt that carries a system-reminder block stays in the digest', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palatine-'));
  const turns = [
    { sessionId: 's1', time: '2026-12-19T10:00:00Z', metadata: { project: 'outer-office' },
      input: { role: 'user', content: [{ type: 'text', text: '<system-reminder>CLAUDE.md loaded</system-reminder>' }, { type: 'text', text: 'design the diary sync' }] },
      output: { role: 'assistant', content: 'Here is a plan.' } },
    { sessionId: 's1', time: '2026-12-19T10:05:00Z', metadata: { project: 'outer-office' },
      input: { role: 'user', content: 'merge it' }, output: { role: 'assistant', content: 'Merged.' } },
  ];
  fs.writeFileSync(path.join(dir, 'turns.json'), JSON.stringify(turns));
  const out = execFileSync('node', [SCRIPT, 'digest', '--in', path.join(dir, 'turns.json'), '--out', path.join(dir, 'digests.md')], { encoding: 'utf8' });
  const d = fs.readFileSync(path.join(dir, 'digests.md'), 'utf8');
  assert.match(d, /design the diary sync/);
  assert.match(out, /1 sessions, 2 turns/);
});
