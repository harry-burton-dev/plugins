# plugins

Harry's own Claude Code plugins, in one marketplace.

| Path | What it is |
|---|---|
| `.claude-plugin/marketplace.json` | The marketplace, named `plugins`. It lists every folder under `plugins/`, plus third-party plugins pinned to an exact commit |
| `plugins/<name>/` | One plugin each, with its own `.claude-plugin/plugin.json` |

## Plugins

| Plugin | What it does |
|---|---|
| `outer-pale` | Outer-Pale's session setup in one plugin, merged from outerpale-startup, outerpale-mem, outerpale-mem-global and outerpale-devops. It writes Harry's global instructions (`instructions/global.md`) to `~/.claude/CLAUDE.md` at session start. It loads repository memory (OneDrive `Claude/memory/<repo>/`) and global memory (`Claude/memory/_global/`), with their nightly dreams. It holds the Linear workflow (one issue per session, one PR per issue), the intent reviewer, the `project-claude-md` skill, and the `receipt` skill, which shows from the session's transcript what actually reached it. On a cloud VM it also updates itself and starts `dockerd` |
| `magister` | A background second perspective on every prompt; findings go to OneDrive `Claude/magister/` |
| `magister-avatar` | A desktop mod: Magister's avatar in the side pane while it runs |
| `send-to-todoist` | A desktop mod: send selected text or a reply's action items to Todoist |
| `jit` | Just-in-time catching tests before every PR |
| `deeper-tasks` | The `deepen` skill: deepen a task before doing it |
| `langfuse-observability` | Langfuse's plugin (session traces to Harry's Langfuse), pinned to a commit; not kept here |

A project's own `CLAUDE.md` is committed in that project's repository. Nothing here copies one in.

## Status

This repository is the master copy of each plugin. Cloud environments are moving off [claude-setup](https://github.com/harry-burton-dev/claude-setup) to the setup script below. Until an environment switches, it still installs claude-setup's older copies (`plugins.lock`).

`outer-pale`'s tests are in `plugins/outer-pale/tests/`. The tests and docs for magister, jit and deeper-tasks (`tests/` and `docs/` in claude-setup) have not moved.

## Cloud environment

Paste this as the environment's setup script. A failed install is printed but doesn't stop sessions from starting.

```bash
#!/usr/bin/env bash
claude plugin marketplace add harry-burton-dev/plugins
for p in outer-pale magister magister-avatar jit deeper-tasks langfuse-observability; do
  claude plugin install "$p@plugins" --scope user || echo "setup: $p failed to install"
done
```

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
claude plugin test plugins/magister-avatar
```

```bash
claude plugin test plugins/send-to-todoist
```
