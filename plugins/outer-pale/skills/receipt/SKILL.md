---
name: receipt
description: Show what actually reached this session - which CLAUDE.md files loaded and whether each matches its source, what the hooks added, what the memory loaders returned, and what memory this session saved - from Claude Code's own transcript, not Claude's word. Use when Harry asks whether his instructions or memory got into a session, or after changing either.
---

Run, with this skill's base directory: `node <base>/../../scripts/receipt.js`

It reads this session's transcript (`~/.claude/projects/<folder>/<session id>.jsonl`). To check another session, pass its transcript's path.

Show Harry its output as it is, in a code block. Each line is marked: ✓ matches its source, ✗ doesn't, ! worth knowing (for example the same text loaded twice), - for information. It exits 1 when any line is ✗. For each ✗, say in one line what it means and the likely cause; don't fix anything unasked.

For the global instructions, the result to look for is "loaded from /root/.claude/CLAUDE.md, same as …": the setup script writes that file, so it loads as a real CLAUDE.md. A ✓ that says only "the session-start hook delivered them" means the file was missing or out of date when the session started, so say that.
