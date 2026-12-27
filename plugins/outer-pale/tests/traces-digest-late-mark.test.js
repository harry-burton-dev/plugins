'use strict';
// Only a session whose first typed prompt is a nightly task's is left out. One where Harry later opens a
// prompt with the same words is his own session, and all of it stays.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'traces.js');
if (!fs.existsSync(SCRIPT)) process.exit(77);

test('a session that only opens a later prompt with a nightly mark stays in the digest', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'traces-'));
  const at = (sessionId, time, input) => ({ sessionId, time: `2026-12-19T${time}:00Z`, input, output: 'OK.' });
  fs.writeFileSync(path.join(dir, 'turns.json'), JSON.stringify([
    at('later-dream', '10:00', 'fix the diary sync'),
    at('later-dream', '10:05', 'Nightly memory consolidation did not run last night, why?'),
    at('later-magister', '11:00', 'add a tab'),
    at('later-magister', '11:05', 'palatine-nightly logged unreachable, look into it'),
    at('dream', '03:42', "Nightly memory consolidation for Harry's repositories."),
    at('dream', '03:50', 'carry on'),
  ]));
  execFileSync('node', [SCRIPT, 'digest', '--in', path.join(dir, 'turns.json'), '--out', path.join(dir, 'd.md')]);
  const d = fs.readFileSync(path.join(dir, 'd.md'), 'utf8');
  assert.doesNotMatch(d, /· dream$/m);
  assert.match(d, /· later-dream$/m);
  assert.match(d, /· later-magister$/m);
});
