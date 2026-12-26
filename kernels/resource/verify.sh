#!/usr/bin/env bash
# Linux. Run with pinned checkouts and an isolated project directory.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
pion="$(cd "${PION_ROOT:?Path to the Pion checkout}" && pwd)"
aeneas="$(cd "${AENEAS_ROOT:?Path to the Aeneas checkout}" && pwd)"
test "$(git -C "$pion" rev-parse HEAD)" = 6003cd5c47db016a2a15e57ce55b0a2f296c7d0f
test "$(git -C "$aeneas" rev-parse HEAD)" = 1dc8ad31b1b062a77c50e29144a6c7bba955fa09
git -C "$pion" diff --quiet HEAD -- lean
git -C "$aeneas" diff --quiet HEAD -- backends/lean
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
proj="${LEAN_WORK:-$tmp/project}"
mkdir -p "$proj/.deps/aeneas" "$tmp/resource"
proj="$(cd "$proj" && pwd)"
cp -R "$here"/{src,pion.toml} "$tmp/resource/"
cp -R "$pion/lean/." "$proj/"
cp -R "$aeneas/backends/lean/." "$proj/.deps/aeneas/"
cat >> "$proj/lakefile.lean" <<'LEAN'

lean_lib FabricCapacity where
  globs := #[.submodules `FabricCapacity]
LEAN
cp "$here/proof/Capacity.lean" "$proj/"
cd "$tmp"
pionc fmt --check "$tmp/resource"
pionc check --json "$tmp/resource"
pionc lint --json "$tmp/resource"
pionc test --release --offline --no-test-cache --json "$tmp/resource"
pionc build --release --no-main --emit-cdylib "$tmp/capacity.so" "$tmp/resource"
python3 "$here/check_native.py" "$tmp/capacity.so"
pionc build --release --no-provenance --no-wasm-opt --target wasm32 --wasm-plugin "$tmp/resource" -o "$tmp/fold.wasm"
pionc extract-lean --json --out "$tmp/gen" "$tmp/resource"
mkdir -p "$proj/FabricCapacity"
cp "$tmp/gen/FabricCapacity/"*.lean "$proj/FabricCapacity/"
cd "$proj"
if grep -Ew 'sorry|admit|axiom|unsafe|native_decide|bv_decide' Capacity.lean FabricCapacity/*.lean; then
  echo "Unexpected trust dependency in the kernel or proof." >&2
  exit 1
fi
if [ "${FETCH_MATHLIB:-1}" = 1 ]; then
  mapfile -t imports < <(find .deps/aeneas/Aeneas PionLean -name '*.lean' -exec awk '
    /^(public )?(meta )?import Mathlib(\.|[[:space:]]|$)/ {
      for (i = 2; i <= NF; i++) if ($i ~ /^Mathlib(\.|$)/) print $i
    }' {} + | sort -u)
  lake exe cache get "${imports[@]}"
fi
lake build FabricCapacity.Funs
lake env lean -DwarningAsError=true Capacity.lean | tee "$tmp/proof.log"
for t in combine_exact nested_exact feasible_iff scaled_feasible_iff; do
  grep -Fxq "'Fabric1.$t' depends on axioms: [propext, Classical.choice, Quot.sound]" "$tmp/proof.log"
done
node "$here/artifact.mjs" "$tmp/fold.wasm" "$@"
