#!/usr/bin/env bash
# Writes the Markdown body of a GitHub release to stdout:
#   - What's changed: the summary in .github/release-notes/<tag>.md when the
#     tagged commit has one, then every commit since the previous tag, grouped
#     by type.
#   - Downloads: one row per platform, linking the files in <assets-dir>.
#
# Usage: release-notes.sh <tag> <assets-dir> [<summary-file>]
#   <summary-file> replaces the tagged summary, e.g. to rewrite the notes of a
#   release that was tagged before its summary was written.
# Needs git history and tags (actions/checkout with fetch-depth: 0).
set -euo pipefail

usage="usage: release-notes.sh <tag> <assets-dir> [<summary-file>]"
tag=${1:?$usage}
assets_dir=${2:?$usage}
summary_file=${3:-}

repo=${GITHUB_REPOSITORY:-$(git remote get-url origin | sed -E 's#(\.git)?$##; s#^.*github\.com[:/]##')}
prev=$(git describe --tags --abbrev=0 --match 'v*' "${tag}^" 2>/dev/null || true)
range=${prev:+$prev..}$tag
base_url="https://github.com/$repo/releases/download/$tag"

# ---------------------------------------------------------------- commits

# Release bumps are noise in a changelog.
commits=$(git log --no-merges --format='%H%x1f%s' "$range" | grep -v $'\x1fchore(release):' || true)
commit_count=$(printf '%s' "$commits" | grep -c . || true)

declare -a features=() fixes=() perf=() other=()
while IFS=$'\x1f' read -r sha subject; do
  [ -n "$sha" ] || continue
  scope="" text=$subject type=""
  if [[ $subject =~ ^([a-z]+)(\(([^\)]+)\))?!?:\ (.+)$ ]]; then
    type=${BASH_REMATCH[1]} scope=${BASH_REMATCH[3]} text=${BASH_REMATCH[4]}
  fi
  text=$(printf '%s' "${text:0:1}" | tr '[:lower:]' '[:upper:]')${text:1}
  line="- ${scope:+**$scope:** }$text ([${sha:0:7}](https://github.com/$repo/commit/$sha))"
  case $type in
    feat) features+=("$line") ;;
    fix) fixes+=("$line") ;;
    perf) perf+=("$line") ;;
    # Keep the type here (docs, test, ci, ...): it is the useful part.
    *) other+=("- ${type:+**$type${scope:+($scope)}:** }$text ([${sha:0:7}](https://github.com/$repo/commit/$sha))") ;;
  esac
done <<<"$commits"

commit_groups() {
  local title
  print_group() {
    title=$1; shift
    [ $# -gt 0 ] || return 0
    printf '\n### %s\n\n' "$title"
    printf '%s\n' "$@"
  }
  print_group "Features" ${features[@]+"${features[@]}"}
  print_group "Fixes" ${fixes[@]+"${fixes[@]}"}
  print_group "Performance" ${perf[@]+"${perf[@]}"}
  print_group "Maintenance" ${other[@]+"${other[@]}"}
}

# ---------------------------------------------------------------- summary

# Optional, written before the release by an agent or a person (see
# .claude/skills/release-notes/SKILL.md). Read from the tagged commit, so what
# is checked out does not matter.
summarize() {
  local text
  if [ -n "$summary_file" ]; then
    text=$(cat "$summary_file")
  else
    text=$(git show "$tag:.github/release-notes/$tag.md" 2>/dev/null) || return 1
  fi
  [ -n "${text//[[:space:]]/}" ] || return 1
  printf '%s\n' "$text"
}

# ---------------------------------------------------------------- downloads

listed=$'\n'  # names of files already linked, one per line

# First file in assets_dir matching a glob (signed or "-unsigned" names alike).
asset() {
  local f
  for f in "$assets_dir"/$1; do
    [ -f "$f" ] && { basename "$f"; return 0; }
  done
  return 1
}

size() { awk -v b="$(wc -c <"$assets_dir/$1")" 'BEGIN { printf "%.1f MB", b / 1048576 }'; }

# link <glob> <label>: sets REPLY to a Markdown link with the file size, or to
# nothing. Not run in a subshell, so the file is remembered in $listed.
link() {
  local name
  REPLY=""
  name=$(asset "$1") || return 0
  listed+="$name"$'\n'
  REPLY=$(printf '[%s](%s/%s) · %s' "$2" "$base_url" "$name" "$(size "$name")")
}

# row <platform> <glob> <label> [<glob> <label>]
row() {
  local main alt=""
  link "$2" "$3"; main=$REPLY
  if [ $# -ge 5 ]; then link "$4" "$5"; alt=$REPLY; fi
  [ -n "$main$alt" ] || return 0
  printf '| %s | %s | %s |\n' "$1" "${main:-—}" "${alt:-—}"
}

downloads() {
  printf '| Platform | Download | Other format |\n|---|---|---|\n'
  row "**macOS** · Apple Silicon (M1 and later)" '*arm64*.dmg' "**Disk image** (.dmg)" '*arm64.app*.zip' "App (.zip)"
  row "**macOS** · Intel" '*amd64*.dmg' "**Disk image** (.dmg)" '*amd64.app*.zip' "App (.zip)"
  row "**Windows** · x64" '*installer*.exe' "**Installer** (.exe)"
  row "**Linux** · x64" '*.deb' "**Debian / Ubuntu** (.deb)" '*.rpm' "Fedora / RHEL (.rpm)"

  local f name sums=() extra=()
  for f in "$assets_dir"/*; do
    [ -f "$f" ] || continue
    name=$(basename "$f")
    if [[ $name == SHA256SUMS-* ]]; then
      sums+=("[${name#SHA256SUMS-}]($base_url/$name)")
    elif [[ $listed != *$'\n'"$name"$'\n'* ]]; then
      extra+=("[$name]($base_url/$name)")
    fi
  done

  echo
  echo "Not sure which Mac you have? Apple menu → **About This Mac**: a chip named *Apple M…* is Apple Silicon."
  if [ ${#extra[@]} -gt 0 ]; then
    printf '\nOther files: %s\n' "$(IFS='|'; echo "${extra[*]}" | sed 's/|/ · /g')"
  fi
  if [ ${#sums[@]} -gt 0 ]; then
    printf '\nSHA-256 checksums: %s\n' "$(IFS='|'; echo "${sums[*]}" | sed 's/|/ · /g')"
  fi
  if compgen -G "$assets_dir/*-unsigned*" >/dev/null; then
    printf '\n> [!WARNING]\n> Files with `-unsigned` in their name are not code-signed. They are for testing, and macOS or Windows will warn when you open them.\n'
  fi
}

# ---------------------------------------------------------------- output

echo "## What's changed"
echo
if summary=$(summarize); then
  printf '%s\n' "$summary"
  if [ "$commit_count" -gt 0 ]; then
    printf '\n<details>\n<summary>All %s commits</summary>\n' "$commit_count"
    commit_groups
    printf '\n</details>\n'
  fi
elif [ "$commit_count" -gt 0 ]; then
  commit_groups | tail -n +2
else
  echo "No changes since ${prev:-the first commit}."
fi

echo
echo "## Downloads"
echo
downloads

if [ -n "$prev" ]; then
  printf '\n**Full changelog**: https://github.com/%s/compare/%s...%s\n' "$repo" "$prev" "$tag"
fi
