# plugins

Harry's own Claude Code plugins and their marketplace, named `plugins`. This repository is the master copy of each plugin. It is public, so cloud setup scripts can install from it: keep secrets out of it.

# Commands

- `claude plugin validate .` checks the marketplace, and `claude plugin validate plugins/<name>` checks one plugin. Both must pass before a PR.
- `claude plugin test plugins/send-to-todoist` runs the mod's tests, and `node --test plugins/palatine/tests/` tests palatine. Run the one your change touches.
- `node --test plugins/outer-pale/tests/` and `bash plugins/outer-pale/tests/hooks.sh` test outer-pale. Both must pass for a change to it.

# Where work happens

- One branch and one PR per change. Claude reviews its own PR, and may squash-merge it once the commands above pass.
- No GitHub Actions here: don't add workflows. The checks are light enough to run in the session, so run them there and say what they printed in the PR.

# Conventions

- A new plugin goes in `plugins/<name>/` and gets an entry in `.claude-plugin/marketplace.json` with `"source": "./plugins/<name>"`.
- A PR that changes a plugin bumps `version` in that plugin's `.claude-plugin/plugin.json`.

# Gotchas

- Cloud environments install from here with the setup script in `README.md`. The PC and server still install claude-setup's older copies (`plugins.lock` there). Don't copy changes back to claude-setup unless asked.
- outer-pale's `instructions/global.md` is Harry's global CLAUDE.md: every session gets it, so change it only when he asks.
- The other plugins' tests and docs are still in claude-setup: `tests/test.sh`, `tests/hook-contract.sh`, `tests/evals/`, `docs/magister.md`, `docs/design/jit-testing.md`.
