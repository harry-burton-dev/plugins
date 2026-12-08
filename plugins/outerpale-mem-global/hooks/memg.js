#!/usr/bin/env node
// outerpale-mem-global's hooks. Silent unless there is something to say; any error prints nothing.
//   node memg.js session-start  (SessionStart) load the global memory; flag proposals not yet uploaded
//   node memg.js stop           (Stop) don't finish with proposals not yet uploaded, and after real work, review what
//                               is worth saving (once per stop; never loops)
//   node memg.js uploaded       (PostToolUse on the OneDrive upload) a proposal that arrived leaves the outbox
//   node memg.js guard          (PreToolUse) the loader only reads
// OUTERPALE_MEM_GLOBAL_HOME (default ~/.outerpale-mem-global) holds the outbox.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

// What the loader may not do: run commands, edit files, or change OneDrive through the connector.
const WRITES = /^(?:Bash|Write|Edit|MultiEdit|NotebookEdit|mcp__.+__sharepoint_(?:upload_file|update_file|delete_item|move_item|rename_item|copy_item|create_folder))$/;
const LOADER = 'outerpale-mem-global:loader';
function home() { return process.env.OUTERPALE_MEM_GLOBAL_HOME || path.join(os.homedir(), '.outerpale-mem-global'); }
function outbox() { return path.join(home(), 'outbox'); }
function pending() { try { return fs.readdirSync(outbox()).filter(f => f.endsWith('.md')); } catch { return []; } }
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
  'session-start'() {
    // Every session, in any repository or none.
    const lines = [`Harry's global memory is in OneDrive Claude/memory/_global/. Before other work, run the ${LOADER} agent in the foreground and keep what it returns. As you learn something that would still be true in another repository, save it as the outerpale-mem-global:memory skill's "Save" section says.`];
    const n = pending().length;
    if (n) lines.push(`${n} global memory proposal(s) in ${outbox()} didn't reach OneDrive. Upload them as the outerpale-mem-global:memory skill's "Save" section says.`);
    out({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lines.map(l => `outerpale-mem-global: ${l}`).join('\n') } });
  },
  stop(input) {
    if (input.stop_hook_active) return;               // already sent back once: never hold the session in a loop
    const reasons = [];
    const n = pending().length;
    if (n) reasons.push(`${n} global memory proposal(s) in ${outbox()} haven't reached OneDrive. Upload them as the outerpale-mem-global:memory skill's "Save" section says, then finish. Don't mention it unless an upload fails.`);
    if (reviewDue(input)) reasons.push(`before finishing, look back over this session's work. Did you learn anything that would still be true in another repository or with none: about Harry, how he works, his environment, or a lesson that carries across projects? Save each as the outerpale-mem-global:memory skill's "Save" section says (Claude/memory/_global/), then finish. If nothing is worth saving, just finish. Don't mention this check.`);
    if (reasons.length) out({ decision: 'block', reason: reasons.map(r => `outerpale-mem-global: ${r}`).join('\n') });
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
    if (input.agent_type !== LOADER || !WRITES.test(input.tool_name)) return;
    out({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'outerpale-mem-global: the global loader only reads memory; it never writes or runs commands.' } });
  },
};

let raw = '';
process.stdin.on('data', c => (raw += c));
process.stdin.on('end', () => { try { const m = modes[process.argv[2]]; if (m) m(JSON.parse(raw || '{}') || {}); } catch {} });
