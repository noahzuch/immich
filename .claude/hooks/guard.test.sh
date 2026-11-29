#!/usr/bin/env bash
# Scripted test for .claude/hooks/guard.sh. Exits non-zero on any mismatch.
set -uo pipefail

HOOK="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/guard.sh"
ROOT="/repo"
export CLAUDE_PROJECT_DIR="$ROOT"
fails=0
total=0

run_case() {
  local expect=$1 desc=$2 json=$3 out code actual
  total=$((total + 1))
  out=$(printf '%s' "$json" | bash "$HOOK" 2>/dev/null)
  code=$?
  if [[ $code -eq 2 ]]; then
    actual=block
  elif [[ $code -eq 0 ]] && jq -e '.hookSpecificOutput.permissionDecision == "ask"' <<<"$out" >/dev/null 2>&1; then
    actual=ask
  elif [[ $code -eq 0 && -z "$out" ]]; then
    actual=allow
  else
    actual="unexpected(exit=$code,out=$out)"
  fi
  if [[ "$actual" == "$expect" ]]; then
    printf 'ok    %-6s %s\n' "$expect" "$desc"
  else
    printf 'FAIL  expected %s, got %s: %s\n' "$expect" "$actual" "$desc"
    fails=$((fails + 1))
  fi
}

bash_case() {
  run_case "$1" "Bash: $2" "$(jq -nc --arg c "$2" '{hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: {command: $c}, cwd: "/repo"}')"
}

edit_case() {
  local expect=$1 tool=$2 path=$3
  run_case "$expect" "${tool}: ${path}" "$(jq -nc --arg t "$tool" --arg p "$path" '{hook_event_name: "PreToolUse", tool_name: $t, tool_input: {file_path: $p}, cwd: "/repo"}')"
}

bash_case block 'gh repo sync'
bash_case block 'gh repo sync noahzuch/immich --source immich-app/immich'
bash_case block 'git push --force origin main'
bash_case block 'git push -f origin main'
bash_case block 'git push origin main -f'
bash_case block 'git push -fu origin feat/x'
bash_case block 'git push origin +main'
bash_case block 'git push --tags'
bash_case block 'git push origin --tags'
bash_case block 'git -C /repo push --force'
bash_case block 'git fetch origin && git push --force origin main'
bash_case block 'git status; git push --tags'
bash_case block 'echo hi | git push -f'

bash_case ask 'gh pr create --repo immich-app/immich --title x --body y'
bash_case ask 'gh pr create -R immich-app/immich'
bash_case ask 'gh pr create --repo=immich-app/immich'
bash_case ask 'gh pr create --base immich-app/immich:main --head noahzuch:contrib/x'
bash_case ask 'git push origin contrib/x && gh pr create -R immich-app/immich --draft'

bash_case allow 'git push --force-with-lease origin upgrade/v3.5.0:main'
bash_case allow 'git push --force-with-lease origin x:main'
bash_case allow 'git push --force-with-lease=main:abc123 origin x:main'
bash_case allow 'git push origin v3.4.2-custom.1'
bash_case allow 'git push origin refs/tags/v3.4.2-custom.1'
bash_case allow 'git push -u origin feat/timeline'
bash_case allow 'gh pr create --title "feat(timeline): x" --body "y"'
bash_case allow 'gh pr create -R noahzuch/immich --fill'
bash_case allow 'gh repo view immich-app/immich'
bash_case allow 'git status'
bash_case allow 'git log --oneline -5 && git diff'
bash_case allow 'mise //server:checklist'
bash_case allow 'git fetch upstream --tags'
bash_case allow 'echo "git push --tagsfoo"'

edit_case block Edit /repo/open-api/immich-openapi-specs.json
edit_case block Write open-api/immich-openapi-specs.json
edit_case block Edit /repo/packages/sdk/src/fetch-client.ts
edit_case block MultiEdit /repo/mobile/generated/openapi/lib/api.dart
edit_case block Write /repo/server/src/queries/asset.repository.sql
edit_case allow Edit /repo/server/src/services/album.service.ts
edit_case allow Write /repo/web/src/lib/queries/timeline.query.ts
edit_case allow Edit /repo/server/src/queries/README.md
edit_case allow Edit /repo/i18n/de.json
run_case block "NotebookEdit: generated path" '{"tool_name":"NotebookEdit","tool_input":{"notebook_path":"/repo/mobile/generated/openapi/x.ipynb"}}'
run_case allow "Read tool ignored" '{"tool_name":"Read","tool_input":{"file_path":"/repo/open-api/immich-openapi-specs.json"}}'

printf '\n%d/%d passed\n' "$((total - fails))" "$total"
[[ $fails -eq 0 ]]
