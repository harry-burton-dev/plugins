#!/usr/bin/env node
// outerpale-mem's hooks. Silent unless there is something to say; any error prints nothing.
//   node mem.js session-start  (SessionStart) load each repository's memory; flag proposals not yet uploaded
//   node mem.js stop           (Stop) don't finish with proposals not yet uploaded, and after real work, review what
//                              is worth saving (once per stop; never loops)
//   node mem.js uploaded       (PostToolUse on the OneDrive upload) a proposal that arrived leaves the outbox
//   node mem.js guard          (PreToolUse) the loader only reads, and the harvester writes only to the two outboxes
// OUTERPALE_MEM_HOME (default ~/.outerpale-mem) holds the outbox.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// What the loader may not do: run commands, edit files, or change OneDrive through the connector.
const WRITES = /^(?:Bash|Write|Edit|MultiEdit|NotebookEdit|mcp__.+__sharepoint_(?:upload_file|update_file|delete_item|move_item|rename_item|copy_item|create_folder))$/;
const LOADER = 'outer-pale:loader';
const HARVESTER = 'outer-pale:harvester';
function home() { return process.env.OUTERPALE_MEM_HOME || path.join(os.homedir(), '.outerpale-mem'); }
function outbox() { return path.join(home(), 'outbox'); }
// The harvester reads old conversations, which can quote anything: what it writes stays in the outboxes (memg.js holds the global one).
function harvesterMay(input) {
  if (input.tool_name !== 'Write') return false;
  const dir = path.dirname(path.resolve(input.cwd || process.cwd(), String((input.tool_input || {}).file_path || '')));
  return dir === outbox() || dir === path.join(process.env.OUTERPALE_MEM_GLOBAL_HOME || path.join(os.homedir(), '.outerpale-mem-global'), 'outbox');
}
function pending() { try { return fs.readdirSync(outbox()).filter(f => f.endsWith('.md')); } catch { return []; } }
// Where the pending proposals go, from each one's repo: header ("" when a file has none).
function destinations() {
  const repos = pending().map(f => { try { return (fs.readFileSync(path.join(outbox(), f), 'utf8').match(/^repo:\s*"?([^"\n]+)"?\s*$/m) || [])[1] || ''; } catch { return ''; } });
  const names = [...new Set(repos.filter(Boolean))].sort();
  return names.length ? ` (for ${names.map(r => `Claude/memory/${r}/`).join(', ')})` : '';
}
// The session's repositories, found as outerpale-startup's session-start hook finds them: the one it
// starts in, or, from a non-git folder (a cloud session with several), each git repository directly under it.
// A repository's name, not its folder's: a linked worktree's folder can be called anything.
function repoName(top) {
  const common = path.resolve(top, execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: top, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim());
  return path.basename(common) === '.git' ? path.basename(path.dirname(common)) : path.basename(top);
}
function repos(cwd) {
  try { return [repoName(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim())]; } catch {}
  try { return fs.readdirSync(cwd).filter(n => fs.existsSync(path.join(cwd, n, '.git'))).sort(); } catch { return []; }
}
// How much work the session has done: the tool calls in its transcript.
function toolUses(file) { try { return (fs.readFileSync(file, 'utf8').match(/"type":"tool_use"/g) || []).length; } catch { return 0; } }
// A session is asked to review what it learned once per REVIEW_EVERY tool calls; the count at the last ask is kept per session.
const REVIEW_EVERY = 20;
function reviewDue(input) {
  const id = String(input.session_id || '').replace(/[^\w-]/g, '');
  if (!id) return false;
  const n = toolUses(input.transcript_path), f = path.join(home(), 'reviewed', id);
  let last = 0;
  try { last = Number(fs.readFileSync(f, 'utf8')) || 0; } catch {}
  if (n - last < REVIEW_EVERY) return false;
  // Unrecorded, it would ask at every stop: skip it instead, and never lose the outbox check.
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, String(n)); return true; } catch { return false; }
}
function out(obj) { process.stdout.write(JSON.stringify(obj)); }

const modes = {
  'session-start'(input) {
    const names = repos(input.cwd || process.cwd());
    const lines = [];
    if (names.length === 1) lines.push(`this repository's memory is in OneDrive Claude/memory/${names[0]}/. Before other work, run the ${LOADER} agent in the foreground with the repository name "${names[0]}", and keep what it returns as this session's memory. As you learn something worth remembering, save it as the outer-pale:memory skill's "Save" section says.`);
    if (names.length > 1) {
      lines.push(`this session has ${names.length} repositories (${names.join(', ')}), each with its own memory in OneDrive Claude/memory/<repo>/. Before other work, run the ${LOADER} agent in the foreground once for each:`);
      for (const r of names) lines.push(`- repository name "${r}" (Claude/memory/${r}/): keep what it returns as ${r}'s memory.`);
      lines.push(`As you learn something worth remembering, save it as the outer-pale:memory skill's "Save" section says, with repo set to the repository it belongs to.`);
    }
    const n = pending().length;
    if (n) lines.push(`${n} memory proposal(s) in ${outbox()}${destinations()} didn't reach OneDrive. Upload them as the outer-pale:memory skill's "Save" section says.`);
    if (lines.length) out({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lines.map(l => `outerpale-mem: ${l}`).join('\n') } });
  },
  stop(input) {
    if (input.stop_hook_active) return;               // already sent back once: never hold the session in a loop
    const reasons = [];
    const n = pending().length;
    if (n) reasons.push(`${n} memory proposal(s) in ${outbox()}${destinations()} haven't reached OneDrive. Upload them as the outer-pale:memory skill's "Save" section says, then finish. Don't mention it unless an upload fails.`);
    const names = repos(input.cwd || process.cwd());
    if (names.length && reviewDue(input)) reasons.push(`before finishing, look back over this session's work. Did you learn anything a future session on ${names.map(r => `${r} (Claude/memory/${r}/)`).join(', ')} should know that the code and CLAUDE.md don't already say: a decision and why, a preference of Harry's, a project pattern, a known issue? Save each as the outer-pale:memory skill's "Save" section says, then finish. If nothing is worth saving, just finish. Don't mention this check.`);
    if (reasons.length) out({ decision: 'block', reason: reasons.map(r => `outerpale-mem: ${r}`).join('\n') });
  },
  uploaded(input) {
    const name = path.basename(String((input.tool_input || {}).filename || ''));
    const resp = typeof input.tool_response === 'string' ? input.tool_response : JSON.stringify(input.tool_response || '');
    // "error" counts only outside the file's own name and URL (a proposal may be called …-error-handling.md).
    const said = resp.split(name).join('').replace(/https?:\/\/\S+/g, '');
    if (!/\.md$/.test(name) || !/webUrl/.test(resp) || /\berror\b/i.test(said)) return;
    fs.rmSync(path.join(outbox(), name), { force: true });
  },
  guard(input) {
    if (input.agent_type === HARVESTER && WRITES.test(input.tool_name) && !harvesterMay(input)) {
      out({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `outerpale-mem: the harvester only writes proposals, into ${outbox()} or the global memory's outbox.` } });
      return;
    }
    if (input.agent_type !== LOADER || !WRITES.test(input.tool_name)) return;
    out({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'outerpale-mem: the loader only reads memory; it never writes or runs commands.' } });
  },
};

let raw = '';
process.stdin.on('data', c => (raw += c));
process.stdin.on('end', () => { try { const m = modes[process.argv[2]]; if (m) m(JSON.parse(raw || '{}') || {}); } catch {} });
