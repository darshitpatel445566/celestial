#!/usr/bin/env bash
# Runs one CI step and keeps its output. If the step fails, the last lines of output are also
# printed as a GitHub error annotation, so the failure can be read without opening the run page.
#
#   scripts/ci-step.sh "Type check" npx tsc --noEmit
#
# Step names must not contain ":" or "," (GitHub annotation titles).
set -uo pipefail

name="$1"
shift
log="$(mktemp)"

"$@" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}

if [ "$code" -ne 0 ]; then
  # Strip colour codes, keep the end of the log, and escape it for a workflow command.
  tail_text="$(sed -E 's/\x1B\[[0-9;]*[A-Za-z]//g' "$log" | tail -n 80 |
    sed -e 's/%/%25/g' -e 's/\r/%0D/g' | sed -e ':a' -e 'N' -e '$!ba' -e 's/\n/%0A/g')"
  echo "::error title=${name} failed::${tail_text}"
fi
exit "$code"
