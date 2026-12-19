#!/usr/bin/env bash
# SessionStart: bring outer-pale up to date on a cloud VM, write Harry's global instructions to
# ~/.claude/CLAUDE.md, start dockerd on a cloud VM, and keep .work/ (scratch and reviews) out of git.
# A project's own CLAUDE.md is committed in its repository and loaded by Claude Code; nothing here
# touches it. Silent when there is nothing to say. What it prints is added to Claude's context.
# A cloud session with several repositories starts in their non-git parent folder, so then .work/ is
# kept out of each git repository directly under it.
set -euo pipefail

root="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
cloud=""; [ "${CLAUDE_CODE_REMOTE:-}" = true ] && cloud=1

# 1. A cloud VM keeps the plugin version its setup script installed for about 7 days. Update it, and
#    take the instructions from the new copy; its hooks run from the next session that has it.
if [ -n "$cloud" ] && command -v claude >/dev/null 2>&1; then
  old="$(node -p "require('$root/.claude-plugin/plugin.json').version" 2>/dev/null || echo '?')"
  if claude plugin marketplace update plugins >/dev/null 2>&1 && claude plugin update outer-pale@plugins >/dev/null 2>&1; then
    # Only a sibling that is an outer-pale version: from a checkout, the parent folder holds other plugins.
    new_root="$(for d in "$(dirname "$root")"/*/; do
      if [ "$(node -p "require('${d}.claude-plugin/plugin.json').name" 2>/dev/null)" = outer-pale ]; then printf '%s\n' "${d%/}"; fi
    done | sort -V | tail -1)"
    new="$(node -p "require('$new_root/.claude-plugin/plugin.json').version" 2>/dev/null || echo '?')"
    if [ -n "$new_root" ] && [ "$new" != "$old" ]; then
      printf 'outer-pale: updated %s → %s; this session runs %s hooks, and the next session that starts from this VM runs %s.\n' "$old" "$new" "$old" "$new"
      root="$new_root"
    fi
  fi
fi

# 2. Global instructions. Claude Code may read ~/.claude/CLAUDE.md before this hook writes it, so a
#    changed file is also printed here. The receipt skill shows which way they arrived.
src="$root/instructions/global.md"
dest="$HOME/.claude/CLAUDE.md"
if [ -f "$src" ] && ! cmp -s "$src" "$dest"; then
  mkdir -p "$HOME/.claude"
  [ -f "$dest" ] && cp "$dest" "$dest.bak-$(date +%Y%m%d%H%M%S)"
  cp "$src" "$dest"
  printf 'outer-pale: wrote Harry'"'"'s global instructions to ~/.claude/CLAUDE.md. In case this session read the old copy, here they are:\n\n'
  cat "$src"
  printf '\n'
fi

# 3. A cloud VM has Docker installed but no daemon. Docker Hub rate-limits the shared egress proxy (429),
#    so docker.io pulls go through Google's mirror.
if [ -n "$cloud" ] && command -v dockerd >/dev/null 2>&1 && ! docker info >/dev/null 2>&1; then
  if [ ! -f /etc/docker/daemon.json ]; then
    mkdir -p /etc/docker && printf '{ "registry-mirrors": ["https://mirror.gcr.io"] }\n' > /etc/docker/daemon.json
  fi
  (setsid dockerd >"${TMPDIR:-/tmp}/dockerd.log" 2>&1 &)
fi

# 4. .work/ stays out of git.
keep_work_out() {  # $1 the repository root
  local exclude
  exclude="$(git -C "$1" rev-parse --git-path info/exclude)"
  case "$exclude" in /*) ;; *) exclude="$1/$exclude" ;; esac
  mkdir -p "$(dirname "$exclude")"
  grep -qx '/.work/' "$exclude" 2>/dev/null && return 0
  # A hand-edited exclude file may lack its last newline; don't glue the pattern onto that line.
  [ -s "$exclude" ] && [ -n "$(tail -c1 "$exclude")" ] && echo >> "$exclude"
  echo '/.work/' >> "$exclude"
}

if top="$(git rev-parse --show-toplevel 2>/dev/null)"; then
  keep_work_out "$top"
  exit 0
fi
for d in */; do
  [ -e "$d.git" ] || continue
  keep_work_out "$PWD/${d%/}"
done
