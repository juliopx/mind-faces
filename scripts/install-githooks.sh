#!/bin/sh
# Turns on the repository's git hooks (.githooks/) for this clone, or off again. They are opt-in:
#   commit-msg   the message follows Conventional Commits (scripts/check-commit-msg.mjs)
#   pre-commit   no secret in the staged content (scripts/scan-staged.mjs)
#
#   sh scripts/install-githooks.sh            turn them on (core.hooksPath = .githooks)
#   sh scripts/install-githooks.sh --force    the same, even over another core.hooksPath or hooks it would silence
#   sh scripts/install-githooks.sh --remove   turn them off
#
# The path is relative, so every worktree of the clone runs its own checkout's hooks. While it is set, git
# runs no hook from .git/hooks except commit-msg and pre-commit, which ours call after their own check.
set -eu

cd "$(dirname "$0")/.."
force=false
case "${1:-}" in
    "") ;;
    --force) force=true ;;
    --remove)
        git config --local --unset core.hooksPath || true
        echo "install-githooks: off (core.hooksPath unset for this clone)"
        exit 0 ;;
    *) echo "usage: sh scripts/install-githooks.sh [--force|--remove]" >&2; exit 2 ;;
esac

current=$(git config --get core.hooksPath || true)
if [ -n "$current" ] && [ "$current" != ".githooks" ] && [ "$force" = false ]; then
    echo "install-githooks: core.hooksPath is already '$current' (local or global config)." >&2
    echo "  Setting it for this clone would stop those hooks here; rerun with --force to do it anyway." >&2
    exit 1
fi

hooks_dir="$(git rev-parse --git-common-dir)/hooks"
lost=""
for hook in "$hooks_dir"/*; do
    [ -f "$hook" ] && [ -x "$hook" ] || continue
    name=$(basename "$hook")
    case "$name" in *.sample|commit-msg|pre-commit) continue ;; esac
    lost="$lost $name"
done
if [ -n "$lost" ] && [ "$force" = false ]; then
    echo "install-githooks: these hooks in $hooks_dir would stop running:$lost" >&2
    echo "  Rerun with --force to turn ours on anyway." >&2
    exit 1
fi

git config --local core.hooksPath .githooks
echo "install-githooks: on (commit-msg, pre-commit); 'sh scripts/install-githooks.sh --remove' turns them off"
