import type { Dispatch } from "./dispatch";
import { fail } from "../format";

// Interpolate only bounded nonnegative integers, never model or user text.
// All input labels, guard details and customer identifiers stay in Studio.
function nat(v:number) {
  if(!Number.isSafeInteger(v)||v<0||v>256) fail("Invalid dispatch proof numeral.");
  return String(v);
}
const digits=(vs:number[])=>"["+vs.map(nat).join(",")+"]";

export function dispatchProof(d:Dispatch) {
  const {game:g,plan,control,machine,root}=d;
  const best=plan.frontier[0],possible=plan.ceiling[0];
  const rows=machine?.states.map(s=>digits(s.next.map(n=>n===null?0:n+1)))??[];
  return `import Std

/- Fabric1. Finite turn assignments on an explicit table.
   Inputs 0, 1 and 2 mean fail, pass and unknown. The first free turn
   is least significant. A dispatcher must have an admissible response.
   At an outside turn a zero child invalidates the whole prefix.
   Only the supplied table is checked. The proof does not cover the
   provenance of measurements, controller or simulation. -/
set_option maxHeartbeats 5000000
set_option maxRecDepth 8192

namespace Fabric1.Dispatch

def subsets : List Nat → List (List Nat)
  | [] => [[]]
  | x :: xs =>
    let ys := subsets xs
    ys ++ ys.map (List.cons x)

theorem included {ys xs : List Nat} (h : ys.Sublist xs) : ys ∈ subsets xs := by
  induction h with
  | slnil => simp [subsets]
  | cons _ _ ih =>
    rw [subsets, List.mem_append]
    exact Or.inl ih
  | cons_cons x h ih =>
    rw [subsets, List.mem_append]
    exact Or.inr (List.mem_map.mpr ⟨_, ih, rfl⟩)

def kept (base : Nat) (scores rights : List Nat) (hope : Bool) :
    Nat → Nat → Nat → Nat → Nat
  | 0, _, index, _ =>
    match scores[index]? with
    | some 1 => 1
    | some 2 => if hope then 1 else 0
    | _ => 0
  | k+1, t, index, stride =>
    let children := (List.range base).map fun j =>
      kept base scores rights hope k (t+1) (index+stride*j) (stride*base)
    if rights.contains t || !(children.contains 0) then children.sum else 0

def Best (f : List Nat → Nat) (available : List Nat) (p : List Nat) :=
  p.Sublist available ∧
  ∀ q, q.Sublist available → 0 < f q →
    0 < f p ∧ p.length ≤ q.length ∧ (p.length = q.length → f q ≤ f p)

def better (f : List Nat → Nat) (p q : List Nat) : Bool :=
  decide (0 < f p ∧ p.length ≤ q.length ∧ (p.length = q.length → f q ≤ f p))

theorem optimum {f : List Nat → Nat} {available p : List Nat}
    (admissible : p.Sublist available)
    (check : (subsets available).all (fun q => f q == 0 || better f p q) = true) :
    Best f available p := by
  refine ⟨admissible, ?_⟩
  intro q sub wins
  have h := (List.all_eq_true.mp check) q (included sub)
  rw [Bool.or_eq_true, beq_iff_eq] at h
  exact of_decide_eq_true (h.resolve_left (Nat.ne_of_gt wins))

def base : Nat := ${nat(g.width)}
def slots : Nat := ${nat(g.slots-g.fixed.length)}
def turn : Nat := ${nat(g.fixed.length+1)}
def fixedStart : List Nat := ${digits(g.fixed)}
def scores : List Nat := ${digits(g.outcomes.map(k=>k==="pass"?1:k==="unknown"?2:0))}
def available : List Nat := ${digits(plan.available)}
def safest : List Nat := ${digits(best?.turns??[])}
def possible : List Nat := ${digits(possible?.turns??[])}
def selected : List Nat := ${digits(control)}
def edges : List (List Nat) := [${rows.join(",")}]

variable (rights : List Nat)
def reliable := kept base scores rights false slots turn 0 1
def optimistic := kept base scores rights true slots turn 0 1

theorem minimum : Best reliable available safest :=
  optimum (by decide +kernel) (by decide +kernel)

theorem minimumOptimistic : Best optimistic available possible :=
  optimum (by decide +kernel) (by decide +kernel)

theorem counts :
    2 ≤ base ∧ base ≤ 4 ∧ fixedStart.length + 1 = turn ∧
    fixedStart.length + slots ≤ 12 ∧
    (fixedStart.all (fun x => x < base)) = true ∧
    available.Sublist (List.range' turn slots) ∧
    scores.length = base^slots ∧ scores.length ≤ 64 ∧
    (scores.all (fun x => x ≤ 2)) = true ∧
    selected.Sublist available ∧
    reliable safest = ${nat(best?.kept??0)} ∧
    optimistic possible = ${nat(possible?.possible??0)} ∧
    reliable selected = ${nat(root.kept)} ∧
    optimistic selected = ${nat(root.possible)} := by
  decide +kernel

/- Row n describes state n. A destination uses one plus the row number
   so zero can denote a disallowed branch. A listed empty row accepts. -/
def follows : Nat → Nat → Nat → Bool
  | 0, _, q => edges[q]? == some []
  | k+1, i, q =>
    let row := edges[q]?.getD []
    match row[i % base]?.getD 0 with
    | 0 => false
    | j+1 => follows k (i/base) j

def enabled : Nat → Nat → Nat → Nat → List Nat
  | 0, _, i, _ => if scores[i]? == some 1 then [i] else []
  | k+1, t, i, stride =>
    let children := (List.range base).map fun j =>
      enabled k (t+1) (i+stride*j) (stride*base)
    if selected.contains t || children.all (fun xs => !xs.isEmpty)
    then children.flatten else []

def keptOrders := enabled slots turn 0 1

def totalOnOutside : Nat → Nat → Nat → Bool
  | 0, _, q => edges[q]? == some []
  | k+1, t, q =>
    let row := edges[q]?.getD []
    row.length == base && row.any (fun x => x > 0) && row.all (fun x =>
      match x with
      | 0 => selected.contains t
      | j+1 => totalOnOutside k (t+1) j)

theorem language :
    ((List.range (base^slots)).all (fun i =>
      follows slots i 0 == keptOrders.contains i)) = true ∧
    keptOrders.length = reliable selected ∧
    (0 < reliable selected → totalOnOutside slots turn 0 = true) := by
  decide +kernel

#print axioms minimum
#print axioms minimumOptimistic
#print axioms counts
#print axioms language
end Fabric1.Dispatch
`;
}
