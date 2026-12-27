'use strict';
// --clip takes a positive number: zero, a negative, an empty or a missing value is an error, and no digest is written.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'traces.js');
if (!fs.existsSync(SCRIPT)) process.exit(77);

test('digest refuses a --clip that is zero, negative, empty or missing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'traces-'));
  const turns = path.join(dir, 'turns.json');
  const out = path.join(dir, 'd.md');
  fs.writeFileSync(turns, JSON.stringify([{ sessionId: 's1', time: '2026-12-19T10:00:00Z', input: 'a', output: 'b' }]));
  for (const clip of [['0'], ['-5'], [''], []]) {
    const r = spawnSync('node', [SCRIPT, 'digest', '--in', turns, '--out', out, '--clip', ...clip], { encoding: 'utf8' });
    assert.strictEqual(r.status, 1, `--clip ${JSON.stringify(clip)}`);
    assert.match(r.stderr, /--clip/);
    assert.ok(!fs.existsSync(out), 'nothing written');
  }
});
