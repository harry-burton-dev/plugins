#!/usr/bin/env node
// Magister's hooks. Silent unless there is something to say; any error prints nothing.
//   node magister.js session-start  (SessionStart) findings an earlier run didn't get into OneDrive
//   node magister.js guard          (PreToolUse) Magister writes only to its outbox and runs no shell; nothing else reads its findings
//   node magister.js uploaded       (PostToolUse on the OneDrive upload) a finding that arrived leaves the outbox
// Magister runs once a night over Langfuse traces (the magister skill), not on prompts.
// MAGISTER_HOME (default ~/.magister) holds the outbox; the eval runner points it elsewhere.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const AGENT = 'palatine:magister';

function home() { return process.env.MAGISTER_HOME || path.join(os.homedir(), '.magister'); }
function outbox() { return path.join(home(), 'outbox'); }
function context(event, text) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: `magister: ${text}` } }));
}
function deny(reason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `magister: ${reason}` } }));
}
// Text a command only passes along (a heredoc's body, a commit message, a PR's title or body) reads nothing,
// unless the shell runs something inside it: $(...) or backticks in double quotes or an unquoted heredoc.
const RUNS = /\$\(|`/;
function spoken(cmd) {
  return cmd
    .replace(/(<<-?\s*(['"]?)(\w+)\2)([^\n]*)\n([\s\S]*?)\n\s*\3[ \t]*(?=\n|$)/g,
      (all, open, quote, tag, rest, body) => (quote || !RUNS.test(body) ? `${open}${rest}` : all))
    .replace(/(?:-m|--message|--body|--title|-[fF]\s+(?:body|title)=)(?:\s+|=)?("(?:[^"\\]|\\.)*"|'[^']*')/g,
      (all, arg) => (arg[0] === '"' && RUNS.test(arg) ? all : ''));
}
function inside(file, dir) { const r = path.relative(dir, file); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); }

const modes = {
  'session-start'() {
    let n = 0;
    try { n = fs.readdirSync(outbox()).filter(f => f.endsWith('.md')).length; } catch {}
    if (n) context('SessionStart', `${n} Magister finding(s) in ${outbox()} didn't reach OneDrive. Launch the ${AGENT} agent in the background to upload them, as the magister skill's "Upload" section says; don't read them yourself.`);
  },
  guard(input) {
    const tool = input.tool_name;
    const ti = input.tool_input || {};
    const cwd = input.cwd || process.cwd();
    if (input.agent_type !== AGENT) {
      // The finding is for Harry: the session gets only its link, so it can't act on what it says.
      const why = 'a Magister finding is for Harry to read in OneDrive, not for this session. Pass on its link only.';
      if (/__(?:read_resource|download_file_content|read_file_content)$/.test(tool) && /Claude\/magister\b/i.test(JSON.stringify(ti))) return deny(why);
      if (tool === 'Bash' && /\.magister\b/.test(spoken(String(ti.command || '')))) return deny(why);
      const p = ti.file_path || ti.path;
      const f = p && path.resolve(cwd, p);
      if (/^(?:Read|Grep|Glob)$/.test(tool) && f && (f === home() || inside(f, home()))) return deny(why);
      return;
    }
    if (tool === 'Bash') return deny('Magister runs no shell commands. Read, search the web, and write findings and variants to its outbox.');
    if (!/^(?:Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) return;
    const file = path.resolve(cwd, ti.file_path || ti.notebook_path || '');
    if (!inside(file, home())) return deny(`Magister writes only into ${home()}, never into the project: ${file}`);
  },
  uploaded(input) {
    const name = path.basename(String((input.tool_input || {}).filename || ''));
    const resp = typeof input.tool_response === 'string' ? input.tool_response : JSON.stringify(input.tool_response || '');
    // "error" counts only outside the file's own name and URL (a proposal may be called …-error-handling.md).
    const said = resp.split(name).join('').replace(/https?:\/\/\S+/g, '');
    if (!/\.md$/.test(name) || !/webUrl/.test(resp) || /\berror\b/i.test(said)) return;
    fs.rmSync(path.join(outbox(), name), { force: true });
  },
};

let raw = '';
process.stdin.on('data', c => (raw += c));
process.stdin.on('end', () => { try { const m = modes[process.argv[2]]; if (m) m(JSON.parse(raw || '{}') || {}); } catch {} });
