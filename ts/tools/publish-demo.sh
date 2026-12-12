#!/usr/bin/env bash
# Publishes the demo page (ts/demo) to GitHub Pages: builds it from this checkout and commits the
# result to the gh-pages branch, which Pages serves at https://juliopx.github.io/mind-faces/.
# Run it from a clean checkout of main after a merge that changes the demo or the library.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
if [[ -n "$(git status --porcelain)" ]]; then echo "publish-demo: the checkout has changes; commit or drop them first" >&2; exit 1; fi
remote="$(git remote get-url origin)"
sha="$(git rev-parse --short HEAD)"

pnpm -C ts demo:build

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git clone -q --depth 1 --branch gh-pages "$remote" "$work"
find "$work" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -R ts/demo/dist/. "$work/"
touch "$work/.nojekyll"
cd "$work"
git add -A
if git diff --cached --quiet; then echo "publish-demo: nothing changed"; exit 0; fi
git commit -q -m "Demo page built from main $sha"
git push -q origin gh-pages
echo "publish-demo: published $sha to https://juliopx.github.io/mind-faces/"
