#!/usr/bin/env node
// What reached this session, against each source: node receipt.js [transcript.jsonl]
// Reads Claude Code's own record of the session, not Claude's word for it:
//   - "instructions" attachments: every CLAUDE.md that loaded, with its text;
//   - "hook_additional_context" attachments: what each hook added;
//   - Agent results: what the memory loaders returned;
//   - tool results: memory proposals uploaded to OneDrive.
// ✓ matches its source, ✗ doesn't (exit 1), ! worth knowing, - for information.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8')).version;
const globalSrc = fs.readFileSync(path.join(root, 'instructions', 'global.md'), 'utf8');
const same = (a, b) => String(a).trimEnd() === String(b).trimEnd();

function findTranscript() {
  if (process.argv[2]) return process.argv[2];
  const dir = path.join(os.homedir(), '.claude', 'projects');
  const all = fs.readdirSync(dir).flatMap(d => {
    try { return fs.readdirSync(path.join(dir, d)).filter(f => f.endsWith('.jsonl')).map(f => path.join(dir, d, f)); } catch { return []; }
  });
  const sid = process.env.CLAUDE_CODE_SESSION_ID;
  const own = sid && all.find(f => path.basename(f) === `${sid}.jsonl`);
  return own || all.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

const file = findTranscript();
const records = fs.readFileSync(file, 'utf8').split('\n').flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
const att = type => records.filter(r => r.type === 'attachment' && r.attachment && r.attachment.type === type).map(r => r.attachment);
// Claude Code can load a CLAUDE.md after the session starts (another repository, after compaction), as a later
// "instructions" attachment; count every file once, as it first loaded.
const loaded = [];
for (const a of att('instructions')) for (const f of a.files || []) if (!loaded.some(g => g.path === f.path)) loaded.push(f);
const hookTexts = att('hook_additional_context').flatMap(a => [].concat(a.content || []).map(c => ({ event: a.hookName || a.hookEvent, text: String(c) })));

const lines = [`outer-pale ${version} receipt for ${file}`];
let failed = false;
const say = (mark, text) => { lines.push(`${mark} ${text}`); if (mark === '✗') failed = true; };

// Global instructions: the file Claude Code loaded, or the hook's copy, against instructions/global.md.
const userFile = path.join(os.homedir(), '.claude', 'CLAUDE.md');
const user = loaded.find(f => f.path === userFile);
const byHook = hookTexts.some(h => h.text.includes(globalSrc.trim()));
const source = `outer-pale ${version} instructions/global.md`;
if (user && same(user.content, globalSrc)) say('✓', `global instructions: loaded from ${userFile}, same as ${source}`);
else if (user && byHook) say('✓', `global instructions: the file loaded from ${userFile} differs from ${source}, but the session-start hook delivered the current text`);
else if (user) say('✗', `global instructions: loaded from ${userFile}, but it differs from ${source}`);
else if (byHook) say('✓', `global instructions: not loaded from ~/.claude/CLAUDE.md, but the session-start hook delivered them`);
else say('✗', `global instructions: neither loaded from ${userFile} nor delivered by the session-start hook`);

// Project CLAUDE.md: for each repository in the session, the file loaded against what is committed.
function git(dir, ...args) { try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } }
const top = git(process.cwd(), 'rev-parse', '--show-toplevel');
const repos = top ? [top.trim()] : fs.readdirSync(process.cwd()).map(d => path.join(process.cwd(), d)).filter(d => fs.existsSync(path.join(d, '.git')));
for (const repo of repos) {
  const name = path.basename(repo), claudeMd = path.join(repo, 'CLAUDE.md');
  const got = loaded.find(f => f.path === claudeMd);
  if (!fs.existsSync(claudeMd)) { say('-', `${name}: no CLAUDE.md`); continue; }
  if (!got) { say('✗', `${name}: CLAUDE.md is there but didn't load`); continue; }
  const head = git(repo, 'show', 'HEAD:CLAUDE.md');
  if (head === null) say('✗', `${name}: CLAUDE.md loaded, but it isn't committed`);
  else if (same(got.content, head)) say('✓', `${name}: CLAUDE.md loaded, committed, same as HEAD`);
  else say('✗', `${name}: CLAUDE.md loaded, but it differs from HEAD (uncommitted edits)`);
}

// The same text arriving more than once costs context and says nothing new.
const deliveries = loaded.map(f => ({ where: f.path, text: f.content }));
if (byHook) deliveries.push({ where: 'the session-start hook', text: globalSrc });
const seen = new Map();
for (const d of deliveries) {
  const key = String(d.text).trimEnd();
  if (seen.has(key)) say('!', `the same text loaded twice: ${seen.get(key)} and ${d.where}`);
  else seen.set(key, d.where);
}

// Memory: what each loader returned, and what this session saved.
const runs = records.filter(r => r.toolUseResult && /(^|:)(global-)?loader$/.test(r.toolUseResult.agentType || '')).map(r => r.toolUseResult);
for (const [want, isGlobal] of [['outer-pale:loader', false], ['outer-pale:global-loader', true]]) {
  const mine = runs.filter(r => /global/.test(r.agentType) === isGlobal);
  if (!mine.length) { say('✗', `memory ${want}: never ran`); continue; }
  for (const r of mine) {
    const text = (r.handbackReport && r.handbackReport.text) || [].concat(r.content || []).map(c => c.text || c).join('\n');
    const n = (String(text).match(/^- \[/gm) || []).length;
    const heading = (String(text).match(/^## .*/m) || [''])[0].replace(/^## /, '');
    if (r.status !== 'completed') say('✗', `memory ${r.agentType}: failed (${r.status})`);
    else if (!n) say('!', `memory ${r.agentType}: ran, but returned no entries`);
    else say('✓', `memory ${r.agentType}: returned ${n} ${n === 1 ? 'entry' : 'entries'}${heading ? ` (${heading})` : ''}`);
  }
}
const saved = new Map();
for (const r of records) {
  for (const c of [].concat((r.message && r.message.content) || [])) {
    if (!c || c.type !== 'tool_result') continue;
    const text = [].concat(c.content || []).map(x => (typeof x === 'string' ? x : x.text || '')).join('\n');
    for (const m of text.matchAll(/\/Claude\/memory\/([^/\s]+)\/log\/\S+/g)) saved.set(m[0], m[1]);
  }
}
const counts = {};
for (const folder of saved.values()) counts[folder] = (counts[folder] || 0) + 1;
const parts = Object.entries(counts).map(([folder, n]) => `${n} to Claude/memory/${folder}`);
lines.push(`- memory saved this session: ${parts.length ? parts.join(', ') : 'none'}`);

const hookLines = new Map();
for (const h of hookTexts) { const l = `${h.event}: ${h.text.split('\n')[0].slice(0, 120)}`; hookLines.set(l, (hookLines.get(l) || 0) + 1); }
for (const [l, n] of hookLines) lines.push(`- hooks: ${l}${n > 1 ? ` (×${n})` : ''}`);

process.stdout.write(lines.join('\n') + '\n');
process.exit(failed ? 1 : 0);
