#!/usr/bin/env bash
# Rebuild and check trusted numeric examples only. No files are accepted as input.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
node kernels/resource/receipts.mjs "$work"
(
  cd "$work"
  lean --version
  for sample in Grid Reserve Complete Over Inputs Any Wide Huge Switch Single Safe; do
    lean -j1 -DwarningAsError=true "$sample.lean"
    echo "Verified $sample"
  done
  for name in Coverage Peak Allowance Count Limit Request Exclusion; do
    if lean -j1 -DwarningAsError=true "Bad$name.lean" >bad.log 2>&1; then
      echo "Unexpected acceptance of changed $name" >&2
      exit 1
    fi
    grep -q 'error: Tactic .decide. proved that the proposition' bad.log || { cat bad.log; exit 1; }
    echo "Rejected changed $name"
  done
)
