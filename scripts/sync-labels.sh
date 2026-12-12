#!/bin/sh
# Creates the labels in .github/labels.yml on the GitHub repository, or updates the colour and description
# of those that exist. It never deletes a label. Run it once from a checkout, with the GitHub CLI logged in as
# a maintainer (`gh auth login`), and again whenever labels.yml changes:
#
#   sh scripts/sync-labels.sh              # the repository of the checkout's origin
#   sh scripts/sync-labels.sh owner/repo   # another repository
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
file="$root/.github/labels.yml"
repo_flag=""
if [ $# -gt 0 ]; then
  repo_flag="--repo=$1"
fi

# labels.yml is a fixed shape (its header says which), so awk reads it without a YAML parser: one
# tab-separated name, colour and description per label, and a failure on any line it does not expect.
labels=$(awk '
  function value(line) { sub(/^[^:]*: "/, "", line); sub(/"[ \t]*$/, "", line); return line }
  /^#/ || /^[ \t]*$/ { next }
  /^- name: "/ { if (name != "") emit(); name = value($0); color = ""; description = ""; next }
  /^  color: "[0-9a-fA-F]{6}"$/ { color = value($0); next }
  /^  description: "/ { description = value($0); next }
  { printf "labels.yml line %d is not a name, color or description: %s\n", NR, $0 > "/dev/stderr"; failed = 1; exit 1 }
  function emit() {
    if (color == "" || description == "") { printf "label \"%s\" lacks a color or a description\n", name > "/dev/stderr"; failed = 1; exit 1 }
    printf "%s\t%s\t%s\n", name, color, description
  }
  END { if (!failed && name != "") emit() }
' "$file")

tab=$(printf '\t')
printf '%s\n' "$labels" | while IFS="$tab" read -r name color description; do
  # shellcheck disable=SC2086 # repo_flag is empty or one word
  gh label create "$name" --color "$color" --description "$description" --force $repo_flag
done
