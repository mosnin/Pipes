import type { Study } from "../study";
import { regressionScreen } from "./screen";

// Only integer masks computed from pair outcomes may enter the Lean source.
// Neither model names, strings from a packet nor user code are interpolated.
export function screenProof(data:Study) {
  const screen=regressionScreen(data);
  const rows=screen.masks.map((mask,i)=>"("+i+","+mask+")");
  const selected=screen.cases.map(({index})=>rows[index]);
  return `import Std

/- Fabric1 · Finite regression screen.
   Each row is a zero-based case number and a bit mask. Bit j means
   candidate j failed one or both time steps, or their comparison.
   The proof checks the supplied matrix only. No statement here
   establishes physical behavior or the correctness of its simulation. -/
set_option maxHeartbeats 2000000

namespace Fabric1

abbrev Row := Nat × Nat

def rejected : List Row → Nat
  | [] => 0
  | row :: rest => row.2 ||| rejected rest

def possible : List Row → List (Nat × Nat)
  | [] => [(0,0)]
  | row :: rest =>
    let prev := possible rest
    (prev ++ prev.map (fun (p : Nat × Nat) => (row.2 ||| p.1, p.2 + 1))).eraseDups

theorem reachable {xs rows : List Row} (h : xs.Sublist rows) :
    (rejected xs, xs.length) ∈ possible rows := by
  induction h with
  | slnil => simp [possible, rejected]
  | cons r h ih =>
    simp only [possible, List.mem_eraseDups, List.mem_append]
    exact Or.inl ih
  | cons_cons r h ih =>
    simp only [possible, List.mem_eraseDups, List.mem_append, List.mem_map]
    exact Or.inr ⟨_, ih, rfl⟩

def verifies (rows chosen : List Row) : Bool :=
  decide (chosen.Sublist rows) &&
  (rejected chosen == rejected rows) &&
  (possible rows).all fun p => (p.1 != rejected rows) || (chosen.length ≤ p.2)

def Minimum (rows chosen : List Row) : Prop :=
  chosen.Sublist rows ∧
  rejected chosen = rejected rows ∧
  ∀ xs : List Row, xs.Sublist rows → rejected xs = rejected rows → chosen.length ≤ xs.length

theorem verified_minimum {rows chosen : List Row} (ok : verifies rows chosen = true) :
    Minimum rows chosen := by
  simp only [verifies, Bool.and_eq_true, decide_eq_true_eq, beq_iff_eq, List.all_eq_true] at ok
  refine ⟨ok.1.1, ok.1.2, ?_⟩
  intro xs sub same
  have check := ok.2 _ (reachable sub)
  simpa [same] using check

def rows : List Row := [${rows.join(",")}]
def chosen : List Row := [${selected.join(",")}]
theorem minimum : Minimum rows chosen :=
  verified_minimum (by decide +kernel)

#print axioms minimum
end Fabric1
`;
}
