#!/usr/bin/env node
// Reads Harry's Claude Code sessions from Langfuse and cuts them to short digests. Read-only.
// The harvest skill uses it here, and palatine's magister skill uses it from its own plugin.
//   node traces.js fetch --since <ISO> --until <ISO> --out <file> [--session <id>]   each turn in the window (of one session);
//                                                                                    exit 3 if Langfuse doesn't answer
//   node traces.js digest --in <file> --out <file> [--clip <characters>]             one digest per session; each message is
//                                                                                    cut to --clip (default 400)
// LANGFUSE_BASE_URL names the server (the environment sets it). LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY sign in
// if set; otherwise the cloud session's proxy adds the environment's saved Langfuse secret.
'use strict';
const fs = require('fs');
const { execFileSync } = require('child_process');

const BASE = (process.env.LANGFUSE_BASE_URL || '').replace(/\/+$/, '');
// The nightly tasks' prompts start with these (Magister's and the dream's): their own sessions are left out.
const MARKS = ['palatine-nightly', 'Nightly memory consolidation'];
// Claude Code attaches <system-reminder> blocks to typed prompts too: drop the blocks, then what is left
// is Harry's unless it is a notification, a subagent's report or a command's output.
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
const MACHINE = /^\s*(?:<(?:task-notification|agent-message|local-command-stdout|wake|relay)\b|\[SYSTEM NOTIFICATION)/;
const CLIP = 400;

class Unreachable extends Error {}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0 || !process.argv[i + 1]) throw new Error(`--${name} is required`);
  return process.argv[i + 1];
}
function option(name) { return process.argv.includes(`--${name}`) ? arg(name) : undefined; }

// curl, not fetch: it follows the session's HTTPS proxy. The key goes on stdin, not the command line.
function get(url) {
  const { LANGFUSE_PUBLIC_KEY: pk, LANGFUSE_SECRET_KEY: sk } = process.env;
  const config = pk && sk ? `user = "${pk}:${sk}"\n` : '';
  let out;
  try {
    out = execFileSync('curl', ['-s', '-m', '60', '-K', '-', '-w', '\n%{http_code}', url], { input: config, encoding: 'utf8', maxBuffer: 1 << 28 });
  } catch (e) {
    throw new Unreachable(`curl failed (${e.status})`);
  }
  const i = out.lastIndexOf('\n');
  const status = Number(out.slice(i + 1));
  if (status !== 200 && status !== 404) throw new Unreachable(`HTTP ${status} from ${new URL(url).pathname}`);
  return { status, body: out.slice(0, i) };
}
function json(r) {
  try { return JSON.parse(r.body); } catch { throw new Unreachable('a 200 that is not JSON (a sign-in or proxy page?)'); }
}

// Langfuse v4: each turn is a root observation. Older servers: the traces endpoint, one trace per turn.
function fetchTurns(since, until, session) {
  if (!BASE) throw new Error('LANGFUSE_BASE_URL is not set');
  const turns = [];
  for (let cursor; ;) {
    const q = new URLSearchParams({ fromStartTime: since, toStartTime: until, isRootObservation: 'true', fields: 'core,basic,io,metadata', limit: '1000' });
    if (session) q.set('sessionId', session);
    if (cursor) q.set('cursor', cursor);
    const r = get(`${BASE}/api/public/v2/observations?${q}`);
    if (r.status === 404 && !cursor) return fetchLegacy(since, until, session);
    if (r.status === 404) throw new Unreachable('HTTP 404 part way through');
    const j = json(r);
    for (const o of j.data || []) turns.push({ traceId: o.traceId, sessionId: o.sessionId, time: o.startTime, input: o.input, output: o.output, metadata: o.metadata });
    cursor = j.meta && j.meta.cursor;
    if (!cursor) return turns;
  }
}
function fetchLegacy(since, until, session) {
  const turns = [];
  for (let page = 1; ; page++) {
    const q = new URLSearchParams({ fromTimestamp: since, toTimestamp: until, limit: '100', page: String(page) });
    if (session) q.set('sessionId', session);
    const r = get(`${BASE}/api/public/traces?${q}`);
    if (r.status === 404) throw new Unreachable('neither the v2 observations nor the traces endpoint exists');
    const j = json(r);
    for (const t of j.data || []) turns.push({ traceId: t.id, sessionId: t.sessionId, time: t.timestamp, input: t.input, output: t.output, metadata: t.metadata });
    if (page >= ((j.meta && j.meta.totalPages) || 1)) return turns;
  }
}

// A turn's input or output: {role, content}, content a string or blocks; sometimes all of it as a JSON string.
function text(v) {
  if (v == null) return '';
  if (typeof v === 'string') {
    if (!/^\s*[[{"]/.test(v)) return v;
    try { return text(JSON.parse(v)); } catch { return v; }
  }
  if (Array.isArray(v)) return v.map(text).join(' ');
  if (typeof v === 'object') return text(v.content ?? v.text ?? '');
  return String(v);
}
function clip(s, max) {
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
function meta(m) {
  if (typeof m === 'string') { try { return JSON.parse(m) || {}; } catch { return {}; } }
  return m || {};
}

function digest(turns, max = CLIP) {
  const sessions = new Map();
  let orphans = 0;
  for (const t of turns) {
    if (!t.sessionId) { orphans++; continue; }
    if (!sessions.has(t.sessionId)) sessions.set(t.sessionId, []);
    sessions.get(t.sessionId).push(t);
  }
  if (orphans && orphans === turns.length) throw new Error(`no session id on any of the ${orphans} turns: check the fetch's fields`);
  const parts = [];
  let kept = 0;
  for (const [id, all] of sessions) {
    all.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    const typed = all.map(t => ({ ...t, prompt: text(t.input).replace(REMINDER, '').trim() }));
    if (typed.some(t => MARKS.some(m => t.prompt.startsWith(m)))) continue;
    const ts = typed.filter(t => t.prompt && !MACHINE.test(t.prompt));
    if (!ts.length) continue;
    kept += ts.length;
    const m = all.map(t => meta(t.metadata)).find(x => x.project) || {};
    const head = `## ${m.project || 'no project'} · ${id}\n${ts[0].time} to ${ts[ts.length - 1].time} · ${ts.length} turns${m.git_branch ? ` · branch ${m.git_branch}` : ''}`;
    parts.push(`${head}\n\n${ts.map(t => `- Harry: ${clip(t.prompt, max)}\n  Claude: ${clip(text(t.output), max)}${t.traceId ? `\n  Trace: ${t.traceId}` : ''}`).join('\n')}`);
  }
  return { text: parts.join('\n\n') + '\n', sessions: parts.length, turns: kept, orphans };
}

if (require.main === module) {
  try {
    const cmd = process.argv[2];
    if (cmd === 'fetch') {
      const turns = fetchTurns(arg('since'), arg('until'), option('session'));
      fs.writeFileSync(arg('out'), JSON.stringify(turns));
      console.log(`${turns.length} turns`);
    } else if (cmd === 'digest') {
      const max = Number(option('clip') ?? CLIP);
      if (!(max > 0)) throw new Error('--clip must be a positive number');
      const d = digest(JSON.parse(fs.readFileSync(arg('in'), 'utf8')), max);
      fs.writeFileSync(arg('out'), d.text);
      console.log(`${d.sessions} sessions, ${d.turns} turns${d.orphans ? `, ${d.orphans} turns with no session left out` : ''}`);
    } else {
      console.error('usage: traces.js fetch --since <ISO> --until <ISO> --out <file> [--session <id>] | digest --in <file> --out <file> [--clip <characters>]');
      process.exit(2);
    }
  } catch (e) {
    if (e instanceof Unreachable) { console.error(`unreachable: ${e.message}`); process.exit(3); }
    console.error(e.message);
    process.exit(1);
  }
}
