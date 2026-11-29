#!/usr/bin/env bash
# PreToolUse guard for the noahzuch/immich fork (see CLAUDE.md "Fork overrides").
# Blocks (exit 2): gh repo sync, git push --force/-f/+refspec without lease,
# git push --tags/--mirror, edits of generated files.
# Asks: gh pr create targeting immich-app/*.
set -uo pipefail

input=$(cat)
tool=$(jq -r '.tool_name // ""' <<<"$input")

block() {
  printf 'Blocked by .claude/hooks/guard.sh: %s\n' "$1" >&2
  exit 2
}

ask() {
  jq -n --arg r "$1" '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $r}}'
  exit 0
}

check_path() {
  local path=$1 root rel
  [[ -z "$path" ]] && return 0
  root=${CLAUDE_PROJECT_DIR:-$(jq -r '.cwd // ""' <<<"$input")}
  rel=$path
  if [[ -n "$root" && "$rel" == "$root"/* ]]; then
    rel=${rel#"$root"/}
  fi
  rel=${rel#./}
  case "$rel" in
    open-api/immich-openapi-specs.json | */open-api/immich-openapi-specs.json | \
      packages/sdk/src/fetch-client.ts | */packages/sdk/src/fetch-client.ts | \
      mobile/generated/openapi/* | */mobile/generated/openapi/* | \
      server/src/queries/*.sql | */server/src/queries/*.sql)
      block "${rel} is a generated file. Never hand-edit it; regenerate with 'mise //:open-api' or 'mise //:sql'."
      ;;
  esac
}

check_git_push() {
  local -a args=("$@")
  local a
  for a in "${args[@]}"; do
    case "$a" in
      --force-with-lease | --force-with-lease=* | --force-if-includes) ;;
      --force | --force=*) block "'git push --force' is not allowed; use --force-with-lease." ;;
      --tags) block "'git push --tags' would push all upstream tags; push only the specific tag (git push origin <tag>)." ;;
      --mirror) block "'git push --mirror' is not allowed (pushes all refs and tags)." ;;
      --*) ;;
      -*f*) block "'git push -f' is not allowed; use --force-with-lease." ;;
      +*) block "force-push via '+<refspec>' is not allowed; use --force-with-lease." ;;
    esac
  done
}

check_segment() {
  local segment=$1
  local -a t
  read -r -a t <<<"$segment"
  local n=${#t[@]} i=0
  while ((i < n)) && [[ "${t[i]}" =~ ^[A-Za-z_][A-Za-z0-9_]*= || "${t[i]}" == "env" || "${t[i]}" == "command" || "${t[i]}" == "sudo" ]]; do
    ((i++))
  done
  ((i < n)) || return 0
  local prog=${t[i]##*/}
  ((i++))

  if [[ "$prog" == "git" ]]; then
    while ((i < n)); do
      case "${t[i]}" in
        -C | -c | --git-dir | --work-tree | --namespace) ((i += 2)) ;;
        -*) ((i++)) ;;
        *) break ;;
      esac
    done
    if ((i < n)) && [[ "${t[i]}" == "push" ]]; then
      check_git_push "${t[@]:i+1}"
    fi
  elif [[ "$prog" == "gh" ]]; then
    local rest=" ${t[*]:i} "
    if [[ "$rest" =~ \ repo\ +sync\  ]]; then
      block "'gh repo sync' is never used on this fork (patch-stack model; upgrades follow docs/fork/upgrading.md)."
    fi
    if [[ "$rest" =~ \ pr\ +create\  ]]; then
      if [[ "$segment" == *immich-app/* ]]; then
        ask "This opens a PR against immich-app (upstream). Only allowed in the contribute-back flow with explicit user approval (branch contrib/<topic> from upstream/main, feature commit only)."
      fi
    fi
  fi
}

check_command() {
  local cmd=$1 segment
  cmd=$(printf '%s' "$cmd" | perl -pe 's/&&|\|\||[;|&()\x60]/\n/g')
  while IFS= read -r segment; do
    [[ -n "${segment//[[:space:]]/}" ]] && check_segment "$segment"
  done <<<"$cmd"
}

case "$tool" in
  Bash)
    check_command "$(jq -r '.tool_input.command // ""' <<<"$input")"
    ;;
  Edit | Write | MultiEdit)
    check_path "$(jq -r '.tool_input.file_path // ""' <<<"$input")"
    ;;
  NotebookEdit)
    check_path "$(jq -r '.tool_input.notebook_path // .tool_input.file_path // ""' <<<"$input")"
    ;;
esac

exit 0
