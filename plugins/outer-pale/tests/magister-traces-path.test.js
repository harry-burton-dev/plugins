'use strict';
// palatine's magister skill runs outer-pale's trace reader from the plugin cache: the path it names must be where it is.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
if (!fs.existsSync(path.join(ROOT, 'scripts', 'traces.js'))) process.exit(77);

test('the path in the magister skill finds a working traces.js in an installed outer-pale', () => {
  const skill = fs.readFileSync(path.join(ROOT, '..', 'palatine', 'skills', 'magister', 'SKILL.md'), 'utf8');
  assert.doesNotMatch(skill, /nightly\.js/, 'the old script is gone');
  const named = (skill.match(/`(~\/\.claude\/plugins\/cache\/[^`]*\.js)`/) || [])[1];
  assert.ok(named, 'the skill names the script in the plugin cache');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'magister-'));
  const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  const market = JSON.parse(fs.readFileSync(path.join(ROOT, '..', '..', '.claude-plugin', 'marketplace.json'), 'utf8')).name;
  fs.cpSync(path.join(ROOT, 'scripts'), path.join(home, '.claude', 'plugins', 'cache', market, 'outer-pale', version, 'scripts'), { recursive: true });
  const script = named.replace('~', home).replace('*', version);
  assert.ok(fs.existsSync(script), named);
  const turns = path.join(home, 'turns.json');
  fs.writeFileSync(turns, JSON.stringify([{ sessionId: 's1', time: '2026-12-19T10:00:00Z', input: 'a', output: 'b' }]));
  const out = execFileSync('node', [script, 'digest', '--in', turns, '--out', path.join(home, 'd.md')], { encoding: 'utf8' });
  assert.match(out, /^1 sessions, 1 turns/);
});
