#!/usr/bin/env bash
# install-hooks.sh — wire the citations gate into this repo's pre-commit hook.
#
# Adds a pre-commit guard that runs `bun run scripts/check-traced.ts` whenever
# the commit touches source files, so an untraced claim number is caught before
# it is committed rather than at build time. Idempotent — safe to run repeatedly.
#
# Two historical footguns this script has to keep dodging, both of which made an
# "installed" hook a silent no-op:
#   1. The repo used to live under a `v1.5/` subdirectory, so the guard matched
#      paths like `v1.5/src/…`. After the repo became its own checkout, no staged
#      path could ever match and the gate never fired once. A guard that cannot
#      match is worse than no guard: it reports success and enforces nothing.
#   2. In a linked worktree — the usual setup when several branches are open —
#      `.git` is a FILE pointing at the real git dir, so `$REPO_ROOT/.git/hooks`
#      does not exist. Hooks are shared, and live in the git COMMON dir; ask git
#      for it instead of assembling the path by hand.

set -euo pipefail

THIS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GIT_COMMON_DIR="$(git -C "$THIS_DIR" rev-parse --path-format=absolute --git-common-dir)"
HOOK="$GIT_COMMON_DIR/hooks/pre-commit"

MARKER="# >>> futuros-traced-gate >>>"
END_MARKER="# <<< futuros-traced-gate <<<"

BLOCK=$(cat <<EOF
$MARKER
# Auto-installed by scripts/install-hooks.sh — runs the citations gate
# when a commit touches source.
if git diff --cached --name-only | grep -qE '^(src|scripts)/'; then
  echo "[traced-gate] source changed — running check-traced.ts"
  # Resolve the tree at COMMIT time, not at install time: the hook lives in the
  # shared common git dir, so ONE install serves every linked worktree — baking in
  # the installing worktree's path would make every other worktree's commit gate
  # validate a stale, unrelated tree.
  ( cd "\$(git rev-parse --show-toplevel)" && bun run scripts/check-traced.ts ) || {
    echo ""
    echo "[traced-gate] commit aborted; fix the violations above or wrap the value in <Traced/>."
    exit 1
  }
fi
$END_MARKER
EOF
)

if [[ -f "$HOOK" ]]; then
  if grep -qF "$MARKER" "$HOOK"; then
    echo "Hook already installed at $HOOK — nothing to do."
    exit 0
  fi
  # Append to existing hook
  printf '\n%s\n' "$BLOCK" >> "$HOOK"
  chmod +x "$HOOK"
  echo "Appended traced-gate to existing $HOOK"
else
  # Create new hook
  {
    echo "#!/usr/bin/env bash"
    echo "set -e"
    echo ""
    echo "$BLOCK"
  } > "$HOOK"
  chmod +x "$HOOK"
  echo "Wrote new $HOOK"
fi
