#!/usr/bin/env bash
# outer-pale's shell-level hook tests: session-start.sh, suggest.js, mem.js and memg.js.
# Ported from claude-setup's tests/test.sh when the plugins merged. Run: bash tests/hooks.sh
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pass=0
fail() { printf 'FAIL: %s\n' "$*"; exit 1; }
ok()   { pass=$((pass + 1)); printf 'ok: %s\n' "$*"; }
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# session-start.sh: global instructions, .work/ out of git, dockerd and self-update on a cloud VM.
hook="$root/hooks/session-start.sh"
global="$root/instructions/global.md"
hs() { (cd "$1" && HOME="$work/hookhome" CLAUDE_PLUGIN_ROOT="$root" CLAUDE_CODE_REMOTE='' bash "$hook"); }
mkdir -p "$work/hookhome/.claude"
git init -q "$work/demo"
out="$(hs "$work/demo")"
cmp -s "$global" "$work/hookhome/.claude/CLAUDE.md" || fail "the global instructions were not written to ~/.claude/CLAUDE.md"
grep -qF "$(head -1 "$global")" <<<"$out" || fail "the written instructions were not handed to Claude"
[ -z "$(hs "$work/demo")" ] || fail "the hook spoke when ~/.claude/CLAUDE.md was already current"
printf '# an old copy\n' > "$work/hookhome/.claude/CLAUDE.md"
out="$(hs "$work/demo")"
cmp -s "$global" "$work/hookhome/.claude/CLAUDE.md" || fail "an old ~/.claude/CLAUDE.md was not replaced"
grep -qx '# an old copy' "$work/hookhome/.claude/"CLAUDE.md.bak-* || fail "the old copy was not backed up"
ok "the global instructions are written to ~/.claude/CLAUDE.md and shown when they change, an old copy backed up; silent when current"
[ ! -e "$work/demo/CLAUDE.md" ] || fail "the hook wrote a project CLAUDE.md"
git init -q "$work/committed" && printf '# own\n' > "$work/committed/CLAUDE.md"
hs "$work/committed" >/dev/null
[ "$(cat "$work/committed/CLAUDE.md")" = '# own' ] || fail "the hook changed a repository's own CLAUDE.md"
ok "a repository's own CLAUDE.md is never written or changed"
grep -qx '/.work/' "$work/committed/.git/info/exclude" || fail ".work/ not excluded"
mkdir -p "$work/committed/.work/notes" && touch "$work/committed/.work/notes/draft.md"
[ "$(git -C "$work/committed" status --porcelain)" = "?? CLAUDE.md" ] || fail ".work/ shows in git status"
hs "$work/demo" >/dev/null
[ "$(grep -cx '/.work/' "$work/demo/.git/info/exclude")" = 1 ] || fail ".work/ exclude line repeated"
ok "the hook keeps .work/ out of git, exactly once after repeated runs"
mkdir -p "$work/empty"
out="$(hs "$work/empty")" || fail "the hook failed in a folder with no repositories"
[ -z "$out" ] || fail "the hook spoke outside a git repository"
ok "silent in a folder that is not, and holds no, git repository"
mkdir -p "$work/multi"
git init -q "$work/multi/demo" && git init -q "$work/multi/other"
for _ in 1 2; do hs "$work/multi" >/dev/null; done
for r in demo other; do
  [ "$(grep -cx '/.work/' "$work/multi/$r/.git/info/exclude")" = 1 ] || fail ".work/ not excluded exactly once in $r"
done
ok "with two repositories under the start folder, .work/ is excluded exactly once in each"

# On a cloud VM: dockerd started when it isn't running, silently; never elsewhere.
mkdir -p "$work/dk/bin" "$work/dk/home/.claude" "$work/dk/repo"
cp "$global" "$work/dk/home/.claude/CLAUDE.md"
printf '#!/bin/sh\n[ -f "%s/up" ]\n' "$work/dk" > "$work/dk/bin/docker"
printf '#!/bin/sh\ntouch "%s/started"\n' "$work/dk" > "$work/dk/bin/dockerd"
chmod +x "$work/dk/bin/docker" "$work/dk/bin/dockerd"
dk() { (cd "$work/dk/repo" && HOME="$work/dk/home" PATH="$work/dk/bin:$PATH" CLAUDE_PLUGIN_ROOT="$root" CLAUDE_CODE_REMOTE="$1" bash "$hook"); sleep 1; }
out="$(dk '')"
[ ! -e "$work/dk/started" ] || fail "dockerd was started off a cloud VM"
touch "$work/dk/up" && out="$(dk true)"
[ ! -e "$work/dk/started" ] || fail "dockerd was started while one was already running"
rm "$work/dk/up" && out="$(dk true)"
[ -e "$work/dk/started" ] || fail "dockerd was not started on a cloud VM with no daemon"
[ -z "$out" ] || fail "starting dockerd printed something"
ok "on a cloud VM the hook starts dockerd when it isn't running, silently, and only there"

# On a cloud VM: the plugin updates itself; the instructions come from the new version.
cache="$work/up/cache/outer-pale"
mkdir -p "$cache/1.0.0" "$work/up/bin" "$work/up/home/.claude"
cp -R "$root/.claude-plugin" "$root/instructions" "$cache/1.0.0/"
# The test's own version, whatever the plugin's real one is.
node -e 'const f=process.argv[1],p=JSON.parse(require("fs").readFileSync(f));p.version="1.0.0";require("fs").writeFileSync(f,JSON.stringify(p))' "$cache/1.0.0/.claude-plugin/plugin.json"
# shellcheck disable=SC2016  # the stand-in claude expands its own variables
printf '#!/bin/sh\necho "$*" >> "%s/calls"\n[ "$1 $2" = "plugin update" ] && [ -f "%s/newer" ] && { mkdir -p "%s/1.1.0"; cp -R "%s/1.0.0/." "%s/1.1.0/"; sed -i "s/\\"1.0.0\\"/\\"1.1.0\\"/" "%s/1.1.0/.claude-plugin/plugin.json"; echo "# new instructions" > "%s/1.1.0/instructions/global.md"; }\nexit 0\n' \
  "$work/up" "$work/up" "$cache" "$cache" "$cache" "$cache" "$cache" > "$work/up/bin/claude"
chmod +x "$work/up/bin/claude"
up() { (cd "$work/empty" && HOME="$work/up/home" PATH="$work/up/bin:$PATH" CLAUDE_PLUGIN_ROOT="$cache/1.0.0" CLAUDE_CODE_REMOTE="$1" bash "$hook"); }
cp "$global" "$work/up/home/.claude/CLAUDE.md"
out="$(up '')"
[ ! -e "$work/up/calls" ] || fail "the plugin was updated off a cloud VM"
[ -z "$out" ] || fail "the hook spoke off a cloud VM with nothing to do"
out="$(up true)"
grep -q 'plugin marketplace update plugins' "$work/up/calls" || fail "the marketplace was not updated on a cloud VM"
grep -q 'plugin update outer-pale@plugins' "$work/up/calls" || fail "the plugin was not updated on a cloud VM"
[ -z "$out" ] || fail "the hook spoke when the plugin was already current"
touch "$work/up/newer" && out="$(up true)"
grep -q 'updated 1.0.0 → 1.1.0' <<<"$out" || fail "an update was not reported"
[ "$(cat "$work/up/home/.claude/CLAUDE.md")" = '# new instructions' ] || fail "the instructions did not come from the updated plugin"
ok "on a cloud VM the plugin updates itself and the instructions come from the new version; never off a VM"

# The suggestion hook: a correction, or a project command run three times, prompts Claude to offer
# a one-line addition to the project CLAUDE.md. Silent otherwise.
suggest="$root/hooks/suggest.js"
sug() { (cd "$work/demo" && HOME="$work/sughome" node "$suggest" "$1" <<<"$2"); }
out="$(sug prompt '{"session_id":"q1","prompt":"No, we always use pnpm here, not npm"}')"
grep -q 'corrected' <<<"$out" || fail "a correction did not prompt a suggestion"
grep -q 'project-claude-md' <<<"$out" || fail "the suggestion did not name the skill"
[ -z "$(sug prompt '{"session_id":"q1","prompt":"now add a footer link"}')" ] || fail "an ordinary prompt prompted a suggestion"
[ -z "$(sug prompt '{"session_id":"q1","prompt":"<task-notification>no, wrong</task-notification>"}')" ] || fail "a notification counted as a correction"
ok "a correction prompts a CLAUDE.md suggestion; ordinary prompts and notifications don't"
bash_call='{"session_id":"q2","tool_name":"Bash","tool_input":{"command":"cd /x && pnpm test --filter web"}}'
for _ in 1 2; do [ -z "$(sug bash "$bash_call")" ] || fail "spoke before the third run"; done
out="$(sug bash "$bash_call")"
grep -q 'pnpm test --filter web' <<<"$out" || fail "a third run of a command did not prompt a suggestion"
[ -z "$(sug bash "$bash_call")" ] || fail "the same command was suggested twice"
for _ in 1 2 3; do o="$(sug bash '{"session_id":"q2","tool_name":"Bash","tool_input":{"command":"git status"}}')"; done
[ -z "$o" ] || fail "an everyday command was suggested"
for _ in 1 2 3; do o="$(sug bash '{"session_id":"q2","tool_name":"Bash","tool_input":{"command":"python3 - <<EOF\nprint(1)\nEOF"}}')"; done
[ -z "$o" ] || fail "an inline script was suggested as a project command"
# shellcheck disable=SC2016 # literal backticks, as a CLAUDE.md writes a command
printf 'Run `make check` before pushing.\n' >> "$work/demo/CLAUDE.md"
for _ in 1 2 3; do o="$(sug bash '{"session_id":"q3","tool_name":"Bash","tool_input":{"command":"make check"}}')"; done
[ -z "$o" ] || fail "a command already in CLAUDE.md was suggested"
ok "a project command run three times is suggested once; everyday and known commands aren't"
# shellcheck disable=SC2016
printf 'Run `make lint` first.\n' > "$work/multi/other/CLAUDE.md"
msug() { (cd "$work/multi" && HOME="$work/sughome" node "$suggest" "$1" <<<"$2"); }
for _ in 1 2 3; do o="$(msug bash '{"session_id":"q6","tool_name":"Bash","tool_input":{"command":"cd other && make lint"}}')"; done
[ -z "$o" ] || fail "a command in one repository's CLAUDE.md was suggested in a multi-repository session"
for _ in 1 2 3; do o="$(msug bash '{"session_id":"q6","tool_name":"Bash","tool_input":{"command":"cd demo && make build"}}')"; done
grep -q 'repository it belongs to (demo, other)' <<<"$o" || fail "a multi-repository suggestion did not name the repositories"
grep -q 'repository it belongs to (demo, other)' <<<"$(msug prompt '{"session_id":"q6","prompt":"No, we always use pnpm"}')" || fail "a multi-repository correction did not name the repositories"
ok "with several repositories, suggestions check every CLAUDE.md and name the repositories"
for p in 'no thats okay' 'No, that'"'"'s fine' 'dont worry about the size limit, always onedrive' 'actually let'"'"'s add a footer'; do
  [ -z "$(sug prompt "{\"session_id\":\"q4\",\"prompt\":\"$p\"}")" ] || fail "\"$p\" counted as a correction"
done
for p in 'That'"'"'s wrong, use the v2 endpoint' 'I told you the tests live in spec/' 'no, you keep forgetting the lockfile'; do
  grep -q 'corrected' <<<"$(sug prompt "{\"session_id\":\"q4\",\"prompt\":\"$p\"}")" || fail "\"$p\" was not seen as a correction"
done
ok "agreement and ordinary instructions are not corrections; clear corrections are"


# mem.js: memory kept in OneDrive, loaded at session start, proposals uploaded before the session ends.
memjs="$root/hooks/mem.js"
mm() { (cd "$1" && HOME="$work/memhome" node "$memjs" "$2" <<<"$3"); }
# The text Claude reads: a hook's additionalContext, or its Stop reason.
ctx() { node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{if(s){const o=JSON.parse(s);process.stdout.write((o.hookSpecificOutput||{}).additionalContext||o.reason||"")}})'; }
out="$(mm "$work/demo" session-start '{}' | ctx)"
grep -q 'outer-pale:loader' <<<"$out" || fail "session start did not ask for memory to be loaded"
grep -q 'Claude/memory/demo/' <<<"$out" || fail "session start did not name the repository's memory folder"
grep -q 'repository name "demo"' <<<"$out" || fail "session start did not give the loader the repository's name"
[ "$(grep -o 'repository name "[^"]*"' <<<"$out" | sort -u | wc -l)" = 1 ] || fail "a single-repository session asked for more than one repository's memory"
ok "session start in a repository loads that repository's memory"
# A cloud session with several repositories starts in their non-git parent folder ($work/multi, from
# the session-start tests above): each repository's memory is asked for, by name.
out="$(mm "$work/multi" session-start '{}' | ctx)"
for r in demo other; do
  grep -q "repository name \"$r\"" <<<"$out" || fail "session start in a parent folder did not ask for $r's memory"
  grep -q "Claude/memory/$r/" <<<"$out" || fail "session start in a parent folder did not name $r's memory folder"
done
grep -q 'repo' <<<"$(grep -i 'save' <<<"$out")" || fail "a multi-repository session was not told to name the repository when saving"
# mem.js and session-start.sh find the same repositories:
# session-start.sh's are the ones it keeps .work/ out of.
mkdir -p "$work/both/notgit" && git init -q "$work/both/b" && git init -q "$work/both/a" && touch "$work/both/file"
hs "$work/both" >/dev/null
startup_repos="$(cd "$work/both" && for d in */; do if grep -qsx '/.work/' "$d.git/info/exclude"; then printf '%s ' "${d%/}"; fi; done)"
mem_repos="$(mm "$work/both" session-start '{}' | ctx | grep -o 'repository name "[^"]*"' | sed 's/.*"\(.*\)"/\1/' | tr '\n' ' ')"
[ "$startup_repos" = "a b " ] || fail "session-start.sh found $startup_repos, not a b"
[ "$mem_repos" = "$startup_repos" ] || fail "mem.js ($mem_repos) and session-start.sh ($startup_repos) found different repositories"
mkdir -p "$work/empty"
[ -z "$(mm "$work/empty" session-start '{}')" ] || fail "memory was loaded in a folder holding no git repository"
ok "from a parent folder, each repository's memory is loaded by name, as session-start.sh finds them; none from a folder with none"
mkdir -p "$work/memhome/.outerpale-mem/outbox" && touch "$work/memhome/.outerpale-mem/outbox/20261127T1000-canary.md"
grep -q '1 memory proposal' <<<"$(mm "$work/demo" session-start '{}')" || fail "an unsent proposal was not flagged at session start"
out="$(mm "$work/demo" stop '{"stop_hook_active":false}')"
grep -q '"block"' <<<"$out" || fail "the session could finish with a proposal not uploaded"
[ -z "$(mm "$work/demo" stop '{"stop_hook_active":true}')" ] || fail "the stop check blocked twice in a row"
mm "$work/demo" uploaded '{"tool_name":"mcp__Microsoft_365__sharepoint_upload_file","tool_input":{"filename":"20261127T1000-canary.md"},"tool_response":"File uploaded (90 bytes).\nwebUrl: https://x"}'
[ ! -e "$work/memhome/.outerpale-mem/outbox/20261127T1000-canary.md" ] || fail "an uploaded proposal stayed in the outbox"
[ -z "$(mm "$work/demo" stop '{"stop_hook_active":false}')" ] || fail "the stop check blocked with an empty outbox"
ok "a session can't finish with memory proposals not uploaded, and isn't held twice; an upload clears the outbox"
printf -- '---\nname: "x"\nrepo: "other"\n---\nx\n' > "$work/memhome/.outerpale-mem/outbox/20261127T1100-other.md"
out="$(mm "$work/multi" stop '{"stop_hook_active":false}')"
grep -q '"block"' <<<"$out" || fail "a multi-repository session could finish with the second repository's proposal not uploaded"
grep -q 'Claude/memory/other/' <<<"$out" || fail "the stop check did not name the proposal's repository"
rm "$work/memhome/.outerpale-mem/outbox/20261127T1100-other.md"
ok "the stop check catches a proposal for the second repository, and names where it goes"
# A session that has done real work is sent back once to save what it learned; short sessions aren't.
tx() { local f="$work/tx-$1.jsonl"; : > "$f"; for _ in $(seq "$2"); do printf '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash"}]}}\n' >> "$f"; done; printf '%s' "$f"; }
st() { printf '{"stop_hook_active":%s,"session_id":"%s","transcript_path":"%s"}' "$1" "$2" "$3"; }
[ -z "$(mm "$work/demo" stop "$(st false r1 "$(tx r1 5)")")" ] || fail "a short session was asked to review its memory"
out="$(mm "$work/demo" stop "$(st false r1 "$(tx r1 25)")")"
grep -q '"block"' <<<"$out" || fail "a session with real work finished without being asked to save what it learned"
grep -q 'outer-pale:memory' <<<"$out" || fail "the review did not point at the memory skill"
grep -q 'Claude/memory/demo/' <<<"$out" || fail "the review did not name the repository's memory"
[ -z "$(mm "$work/demo" stop "$(st true r1 "$(tx r1 25)")")" ] || fail "the review held the session twice in a row"
[ -z "$(mm "$work/demo" stop "$(st false r1 "$(tx r1 30)")")" ] || fail "the review was asked again with little new work"
grep -q '"block"' <<<"$(mm "$work/demo" stop "$(st false r1 "$(tx r1 50)")")" || fail "a long session was not asked to review again after more work"
grep -q '"block"' <<<"$(mm "$work/demo" stop "$(st false r2 "$(tx r2 25)")")" || fail "a second session was not asked because the first one was"
[ -z "$(mm "$work/empty" stop "$(st false r3 "$(tx r3 25)")")" ] || fail "a session with no repository was asked to review repository memory"
ok "a session with real work is sent back once to save what it learned, again after more work; short sessions, a second stop, and no repository aren't"
grep -q '"deny"' <<<"$(mm "$work/demo" guard '{"agent_type":"outer-pale:loader","tool_name":"Write","tool_input":{"file_path":"/x"}}')" || fail "the loader could write"
[ -z "$(mm "$work/demo" guard '{"tool_name":"Write","tool_input":{"file_path":"/x"}}')" ] || fail "the main session was restricted"
ok "the memory loader only reads"
[ -z "$(sug prompt '{"session_id":"q5","prompt":"2) Yes - i meant to do it so parallel sessions can update"}')" ] || fail "\"i meant\" counted as a correction"
ok "\"i meant\" in the person's own explanation is not a correction"

# memg.js: memory every session shares, wherever it runs.
memg="$root/hooks/memg.js"
mgx() { (cd "$1" && HOME="$work/memghome" node "$memg" "$2" <<<"$3"); }
for d in "$work" "$work/demo" "$work/committed"; do
  out="$(mgx "$d" session-start '{}')"
  grep -q 'outer-pale:global-loader' <<<"$out" || fail "global memory was not loaded in $d"
  grep -q 'Claude/memory/_global/' <<<"$out" || fail "session start did not name the global memory folder in $d"
done
ok "global memory is loaded in every session: outside a repository and in any repository"
mkdir -p "$work/memghome/.outerpale-mem-global/outbox" && touch "$work/memghome/.outerpale-mem-global/outbox/20261127T1800-g.md"
grep -q '1 global memory proposal' <<<"$(mgx "$work" session-start '{}')" || fail "an unsent global proposal was not flagged"
grep -q '"block"' <<<"$(mgx "$work" stop '{"stop_hook_active":false}')" || fail "a session could finish with a global proposal not uploaded"
[ -z "$(mgx "$work" stop '{"stop_hook_active":true}')" ] || fail "the global stop check blocked twice"
mgx "$work" uploaded '{"tool_name":"mcp__Microsoft_365__sharepoint_upload_file","tool_input":{"filename":"20261127T1800-g.md"},"tool_response":"File uploaded (9 bytes).\nwebUrl: https://x"}'
[ ! -e "$work/memghome/.outerpale-mem-global/outbox/20261127T1800-g.md" ] || fail "an uploaded global proposal stayed in the outbox"
grep -q '"deny"' <<<"$(mgx "$work" guard '{"agent_type":"outer-pale:global-loader","tool_name":"Bash","tool_input":{}}')" || fail "the global loader could run a command"
ok "global proposals can't be left un-uploaded, the stop check never loops, and the global loader only reads"
[ -z "$(mgx "$work" stop "$(st false g1 "$(tx g1 5)")")" ] || fail "a short session was asked to review its global memory"
out="$(mgx "$work/empty" stop "$(st false g1 "$(tx g1 25)")")"
grep -q '"block"' <<<"$out" || fail "a session with real work finished without being asked to save global lessons"
grep -q 'outer-pale:global-memory' <<<"$out" || fail "the global review did not point at the global memory skill"
[ -z "$(mgx "$work" stop "$(st true g1 "$(tx g1 25)")")" ] || fail "the global review held the session twice in a row"
[ -z "$(mgx "$work" stop "$(st false g1 "$(tx g1 30)")")" ] || fail "the global review was asked again with little new work"
ok "a session with real work is sent back once to save global lessons, in any folder; short sessions and a second stop aren't"
grep -q '_global' "$root/skills/dream/SKILL.md" || fail "the repository dream doesn't leave _global to its own dream"
ok "the repository dream leaves _global to the global dream"


# packages-login.sh: the token comes from GITHUB_PACKAGES_TOKEN or, as the outer-pale environment names it, GITHUB_PACKAGES.
pl="$root/hooks/packages-login.sh"
for var in GITHUB_PACKAGES_TOKEN GITHUB_PACKAGES; do
  h="$work/pl-$var" && mkdir -p "$h"
  (cd "$work/empty" && env -u GITHUB_PACKAGES_TOKEN -u GITHUB_PACKAGES HOME="$h" NPM_CONFIG_USERCONFIG="$h/.npmrc" "$var=ghp_test" bash "$pl")
  grep -qx '//npm.pkg.github.com/:_authToken=ghp_test' "$h/.npmrc" || fail "no npm sign-in from $var"
  [ "$(cat "$h/.config/setpiece/packages-token")" = ghp_test ] || fail "no setpiece token from $var"
done
ok "GitHub Packages sign-in works from GITHUB_PACKAGES_TOKEN or GITHUB_PACKAGES"

printf '%s hook tests passed\n' "$pass"
