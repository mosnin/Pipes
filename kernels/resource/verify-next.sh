#!/usr/bin/env bash
# Compare the shipped Pion 0.1.0 extraction with the 0.4.2 candidate.
# No browser code or shipped artifact is written. Use clean Linux toolchains.
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd)"
mode="${1:-full}"
if [[ $# -gt 1 || ("$mode" != full && "$mode" != --binaries-only) ]]; then
  echo "usage: verify-next.sh [--binaries-only]" >&2
  exit 2
fi
old="$(realpath "${PION_PREVIOUS:?Set PION_PREVIOUS to the 0.1.0 Linux pionc binary}")"
next="$(realpath "${PION_NEXT:?Set PION_NEXT to the 0.4.2 Linux pionc binary}")"
check() { printf '%s  %s\n' "$1" "$2" | sha256sum --check --strict; }
check 7f1b46df3f28929b325b289a93d682af632e3d2312f23ddd3f3a41d61c4301eb "$old"
check f2e8fc28118c4dfacfc1b1b4b06fbd39399a5b79ee2f425aa465f86fe9a4d371 "$next"
if [[ "$mode" == full ]]; then
  pion="$(realpath "${PION_ROOT:?Set PION_ROOT to the Pion 0.4.2 checkout}")"
  aeneas="$(realpath "${AENEAS_ROOT:?Set AENEAS_ROOT to the matching Aeneas checkout}")"
  test "$(git -C "$pion" rev-parse HEAD)" = 052cf6d59dfa2d7e75afd29a7776168c477fe9b7
  test "$(git -C "$aeneas" rev-parse HEAD)" = 2e3d4488280bb8a95411db81019a7854a784861f
fi

tmp="$(realpath "$(mktemp -d)")"
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
mkdir new old
for dest in old new; do cp -R "$here"/{src,pion.toml} "$dest/"; done
# 0.4.2 no longer accepts the old verification directive. The conditional
# logic and C ABI must stay byte-identical to the pinned kernel source.
test "$(grep -c '^#verify$' old/src/lib.pion)" = 1
sed '/^#verify$/d' old/src/lib.pion > new/src/lib.pion
check 1acd65aec1ea50a2af3309b996b1240ed69a68845aa3131b41a89645dbd46549 new/src/lib.pion

node "$here/artifact.mjs"
export PATH="$(dirname "$next"):$PATH"
"$next" fmt --check "$tmp/new"
"$next" check --offline --json "$tmp/new"
"$next" lint --json "$tmp/new"
"$next" test --release --offline --no-test-cache --json "$tmp/new"
"$next" build --release --no-main --emit-cdylib "$tmp/capacity.so" "$tmp/new"
python3 -B "$here/check_native.py" "$tmp/capacity.so"
"$next" build --release --no-provenance --no-wasm-opt --target wasm32 --wasm-plugin "$tmp/new" -o "$tmp/fold.wasm"
node "$here/compare-upgrade.mjs" "$tmp/fold.wasm"
if [[ "$mode" == --binaries-only ]]; then
  echo "Binary checks passed. Lean was not run."
  exit 0
fi

"$next" extract-lean --json --out "$tmp/gen" "$tmp/new"
PATH="$(dirname "$old"):$PATH" "$old" extract-lean --json --out "$tmp/old-gen" "$tmp/old"
# Use only the tracked dependency files from the pinned revisions. Never
# pick up a checkout's .lake artifacts or untracked Lean sources.
mkdir -p project/.deps/aeneas
git -C "$pion" archive HEAD:lean | tar -xf - -C project
git -C "$aeneas" archive HEAD:backends/lean | tar -xf - -C project/.deps/aeneas
cp -R old-gen/FabricCapacity gen/Px project/
cp "$here"/proof/{Capacity,Upgrade,Receipt,Pressure,Bridge}.lean project/
cd project
test "$(cat lean-toolchain)" = leanprover/lean4:v4.36.0
test "$(cat lean-toolchain)" = "$(cat .deps/aeneas/lean-toolchain)"
cat >> lakefile.lean <<'LEAN'

lean_lib FabricCapacity where
  globs := #[.submodules `FabricCapacity]

lean_lib Px where
  globs := #[.submodules `Px]

lean_lib Capacity
LEAN
if grep -Ew 'sorry|admit|axiom|unsafe|native_decide|bv_decide' \
  Capacity.lean Upgrade.lean Receipt.lean Pressure.lean Bridge.lean FabricCapacity/*.lean Px/*.lean Px/FabricCapacity/*.lean; then
  echo "Unexpected trust dependency in the generated kernel or proof." >&2
  exit 1
fi
if [[ "${FETCH_MATHLIB:-1}" = 1 ]]; then
  mapfile -t imports < <(find .deps/aeneas/Aeneas PionLean -name '*.lean' -exec awk '
    /^(public )?(meta )?import Mathlib(\.|[[:space:]]|$)/ {
      for (i=2;i<=NF;i++) if ($i ~ /^Mathlib(\.|$)/) print $i
    }' {} + | sort -u)
  lake exe cache get "${imports[@]}"
fi
lake build Capacity Px.FabricCapacity
lake env bash -euc '
  export LEAN_PATH="$LEAN_PATH:."
  for t in Upgrade Receipt Pressure Bridge; do
    lean -j1 -DwarningAsError=true -o "$t.olean" "$t.lean"
  done
  printf "%s\n" "import Pressure" "#print axioms Fabric1.Receipt.fewer" "#print axioms Fabric1.Receipt.fits_assignment" > Review.lean
  lean -j1 -DwarningAsError=true Review.lean
' | tee "$tmp/result.log"
test "$(wc -l < "$tmp/result.log")" = 16
grep -Fxq "'Fabric1.Receipt.fewer' depends on axioms: [propext, Quot.sound]" "$tmp/result.log"
for theorem in fits_assignment robust encoded_demand installed candidate; do
  grep -Fxq "'Fabric1.Receipt.$theorem' depends on axioms: [propext, Classical.choice, Quot.sound]" "$tmp/result.log"
done
for theorem in pair_agrees exported_exact symbol_lookup code_exact wrong_shape exported_agrees nested_agrees nested_result same_decision scaled_decision; do
  grep -Fxq "'Fabric1.Upgrade.$theorem' depends on axioms: [propext, Classical.choice, Quot.sound]" "$tmp/result.log"
done
echo "Both extractions checked. The deployed kernel is unchanged."
