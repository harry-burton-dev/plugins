# plugins

Harry's own Claude Code plugins, in one marketplace.

| Path | What it is |
|---|---|
| `.claude-plugin/marketplace.json` | The marketplace, named `plugins`. It lists every folder under `plugins/` |
| `plugins/<name>/` | One plugin each, with its own `.claude-plugin/plugin.json` |

## Plugins

| Plugin | What it does |
|---|---|
| `outerpale-startup` | Session start work for every repository: fetches its project `CLAUDE.md` from claude-setup's `projects/`, and a skill to write one |
| `outerpale-mem` | Each repository's memory in OneDrive `Claude/memory/<repo>/`, loaded at session start, consolidated nightly |
| `outerpale-mem-global` | Global memory every session shares, in OneDrive `Claude/memory/_global/` |
| `magister` | A background second perspective on every prompt; findings go to OneDrive `Claude/magister/` |
| `magister-avatar` | A desktop mod: Magister's avatar in the side pane while it runs |
| `send-to-todoist` | A desktop mod: send selected text or a reply's action items to Todoist |
| `jit` | Just-in-time catching tests before every PR |
| `deeper-tasks` | The `deepen` skill: deepen a task before doing it |

## Status

This repository is the master copy of each plugin. They were copied from [claude-setup](https://github.com/harry-burton-dev/claude-setup) at commit `ff5cd0c`, unchanged. claude-setup still holds those older copies, and every machine still installs from there (`plugins.lock`), so a change here reaches no session until claude-setup is switched to install from this repository.

The plugins' tests (`tests/` in claude-setup) and docs (`docs/magister.md`, `docs/memory.md`, `docs/design/jit-testing.md`) have not moved.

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
claude plugin test plugins/magister-avatar
```

```bash
claude plugin test plugins/send-to-todoist
```
