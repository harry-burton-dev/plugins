#!/usr/bin/env bash
# SessionStart: sign this machine in to GitHub Packages (npm.pkg.github.com and ghcr.io) from
# $GITHUB_PACKAGES_TOKEN, a classic token with read:packages. A cloud environment's setup script
# can't read the environment's variables, so this runs at every session start instead.
# It writes the three places the Outer-Pale repositories read the token from:
#   - the user npmrc ($NPM_CONFIG_USERCONFIG or ~/.npmrc), for npm and pnpm;
#   - ~/.docker/config.json, for pulls from ghcr.io (no Docker daemon needed);
#   - ~/.config/setpiece/packages-token, for set-piece-project's scripts (build-local, service-check, deploy).
# Without the token it says so only when a checkout's .npmrc points at GitHub Packages.
set -euo pipefail

# The outer-pale environment names it GITHUB_PACKAGES; GITHUB_PACKAGES_TOKEN is the documented name.
token="${GITHUB_PACKAGES_TOKEN:-${GITHUB_PACKAGES:-}}"
if [ -z "$token" ]; then
  needs=()
  for f in .npmrc */.npmrc; do
    [ -f "$f" ] && grep -q 'npm.pkg.github.com' "$f" && needs+=("$f")
  done
  [ "${#needs[@]}" -eq 0 ] || printf 'outer-pale: %s points at GitHub Packages, but neither GITHUB_PACKAGES_TOKEN nor GITHUB_PACKAGES is set in this cloud environment, so pnpm install of @outer-pale packages and ghcr.io pulls will fail with 401. Tell the user to add it to the cloud environment variables.\n' "${needs[*]}"
  exit 0
fi

umask 077

npmrc="${NPM_CONFIG_USERCONFIG:-$HOME/.npmrc}"
touch "$npmrc"
grep -v '^//npm.pkg.github.com/:_authToken=' "$npmrc" > "$npmrc.tmp" || true
printf '//npm.pkg.github.com/:_authToken=%s\n' "$token" >> "$npmrc.tmp"
mv "$npmrc.tmp" "$npmrc"

mkdir -p "$HOME/.docker"
GHCR_AUTH="$(printf 'token:%s' "$token" | base64 -w0)" node -e '
  const fs = require("fs"), f = process.argv[1];
  let c = {};
  try { c = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
  if (!c || typeof c !== "object" || Array.isArray(c)) c = {};
  c.auths = { ...c.auths, "ghcr.io": { auth: process.env.GHCR_AUTH } };
  fs.writeFileSync(f, JSON.stringify(c, null, 2) + "\n");
' "$HOME/.docker/config.json"

mkdir -p "$HOME/.config/setpiece"
printf '%s' "$token" > "$HOME/.config/setpiece/packages-token"
chmod 600 "$HOME/.config/setpiece/packages-token"
