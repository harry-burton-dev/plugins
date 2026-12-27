# plugins

Harry's own Claude Code plugins, in one marketplace.

| Path | What it is |
|---|---|
| `.claude-plugin/marketplace.json` | The marketplace, named `plugins`. It lists every folder under `plugins/`, plus third-party plugins pinned to an exact commit |
| `plugins/<name>/` | One plugin each, with its own `.claude-plugin/plugin.json` |

## Plugins

| Plugin | What it does |
|---|---|
| `outer-pale` | Outer-Pale's session setup in one plugin, merged from outerpale-startup, outerpale-mem, outerpale-mem-global and outerpale-devops. It writes Harry's global instructions (`instructions/global.md`) to `~/.claude/CLAUDE.md` at session start. It loads repository memory (OneDrive `Claude/memory/<repo>/`) and global memory (`Claude/memory/_global/`), with their nightly dreams, and harvests proposals for them from the day's Langfuse traces. It holds the Linear workflow (one issue per session, one PR per issue), the intent reviewer, the `project-claude-md` skill, and the `receipt` skill, which shows from the session's transcript what actually reached it. On a cloud VM it also updates itself and starts `dockerd` |
| `palatine` | Magister, Harry's second perspective, run once a night by a scheduled task over his Langfuse traces: patterns across sessions, outside research, and choices worth keeping. Findings go to OneDrive `Claude/magister/`, and a run log to `Claude/palatine/run-log.md` |
| `send-to-todoist` | A desktop mod: send selected text or a reply's action items to Todoist |
| `jit` | Just-in-time catching tests before every PR |
| `deeper-tasks` | The `deepen` skill: deepen a task before doing it |
| `langfuse-observability` | Langfuse's plugin (session traces to Harry's Langfuse), pinned to a commit; not kept here |

A project's own `CLAUDE.md` is committed in that project's repository. Nothing here copies one in.

## Status

This repository is the master copy of each plugin. Cloud environments are moving off [claude-setup](https://github.com/harry-burton-dev/claude-setup) to the setup script below. Until an environment switches, it still installs claude-setup's older copies (`plugins.lock`).

`outer-pale`'s tests are in `plugins/outer-pale/tests/`, and `palatine`'s in `plugins/palatine/tests/`. The tests and docs for jit and deeper-tasks, and Magister's older evals and docs (`tests/` and `docs/` in claude-setup), have not moved. Those Magister docs describe the old per-prompt design.

## Cloud environment

Paste this as the environment's setup script. It installs the tools Harry's projects use and then the plugins. A step that fails is printed but doesn't stop sessions from starting. It needs nodejs.org allowed (for Node 26) when the environment's network is limited.

```bash
#!/usr/bin/env bash
# Tools: jq, shellcheck, ripgrep; Node 26 as the default node; pnpm and yarn through corepack.
apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq jq shellcheck ripgrep >/dev/null || echo "setup: apt install failed"
if ! node --version | grep -q '^v26\.'; then
  npm install -g -s n >/dev/null && n -q 26 >/dev/null && hash -r
  # Cloud VMs put /opt/node22/bin ahead of /usr/local on PATH: install over whichever node comes first too.
  node --version | grep -q '^v26\.' || { N_PREFIX="$(dirname "$(dirname "$(command -v node)")")" n -q 26 >/dev/null; hash -r; }
fi
node --version | grep -q '^v26\.' || echo "setup: node 26 is not the default node (is nodejs.org allowed?)"
{ command -v corepack >/dev/null || npm install -g -s corepack >/dev/null; } && corepack enable || echo "setup: corepack enable failed"
# Plugins, from this repository's marketplace.
claude plugin marketplace add harry-burton-dev/plugins
for p in outer-pale palatine jit deeper-tasks langfuse-observability; do
  claude plugin install "$p@plugins" --scope user || echo "setup: $p failed to install"
done
# Global instructions: the installed outer-pale's copy, so every session loads them as a real CLAUDE.md.
src="$(printf '%s\n' "$HOME"/.claude/plugins/cache/plugins/outer-pale/*/ | sort -V | tail -1)instructions/global.md"
if [ -f "$src" ]; then cp "$src" "$HOME/.claude/CLAUDE.md"; else echo "setup: outer-pale's instructions/global.md not found"; fi
```

## Reading traces

The harvest and Magister read sessions back from Langfuse with `plugins/outer-pale/scripts/traces.js`. The environment they run in needs `LANGFUSE_BASE_URL`, and a key that can read. The server must let that address reach `/api/public/v2/observations` (Langfuse v4) or `/api/public/traces` (older). An address that only accepts traces returns 404 for both, and each run then logs `unreachable`.

Give that environment a Viewer (read-only) project key of its own, so ordinary sessions can't read past conversations.

## Use it

```bash
claude plugin marketplace add harry-burton-dev/plugins
```

```bash
claude plugin install <name>@plugins
```

## Check it

There is no CI: run the checks in the session.

```bash
claude plugin validate .
```

```bash
node --test plugins/outer-pale/tests/
```

```bash
bash plugins/outer-pale/tests/hooks.sh
```

```bash
node --test plugins/palatine/tests/
```

```bash
claude plugin test plugins/send-to-todoist
```
