#!/bin/bash
# PreToolUse hook: block `git commit` unless type-check passes.
# Exit 2 blocks the command; stderr is what the agent sees.

# Without this, `| tail` hides the failure and the commit is not blocked.
set -o pipefail

command=$(jq -r '.tool_input.command // empty')

# Match a commit anywhere in the command, e.g. `git add . && git commit`, `git -C dir commit`.
echo "$command" | grep -qE '(^|[;&|(])[[:space:]]*git([[:space:]]+-[cC][[:space:]]+[^[:space:]]+)*[[:space:]]+commit([[:space:]]|$)' || exit 0

if ! npm run type-check --silent 2>&1 | tail -5 >&2; then
  echo "type-check failed: commit blocked" >&2
  exit 2
fi

exit 0
