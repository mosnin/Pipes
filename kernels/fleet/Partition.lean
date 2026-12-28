import Std

/-!
# Fleet partitions

These statements isolate three facts used in the fleet planner. A valid
role may be restricted to two of its members. No job gains a tool with a
non-read effect. A smallest conflicting subset only exceeds the budget by
one role. The last statement checks the comparison used to discard a more
expensive partial partition. It works with either choice of primary cost.

No statement here assumes that the catalog, TypeScript code, principal
identities or live service are correct.
-/
namespace Fabric1.Fleet

abbrev Group := Nat → Prop
abbrev Tools := Nat → Nat → Prop

def Subgroup (g h : Group) := ∀ i, g i → h i
def CanShare (valid : Group → Prop) (i j : Nat) :=
  valid fun k => k = i ∨ k = j

theorem same_component (valid : Group → Prop)
    (restrict : ∀ g h, Subgroup g h → valid h → valid g)
    (component : Nat → Nat)
    (joins : ∀ i j, CanShare valid i j → component i = component j)
    (g : Group) (fits : valid g) (i j : Nat) (hi : g i) (hj : g j) :
    component i = component j := by
  apply joins
  apply restrict _ g _ fits
  intro k hk
  rcases hk with rfl | rfl
  · exact hi
  · exact hj

def Grants (tools : Tools) (g : Group) (t : Nat) : Prop :=
  ∃ i, g i ∧ tools i t

def SameChanges (tools : Tools) (read : Nat → Prop) (g : Group) : Prop :=
  ∀ i j t, g i → g j → ¬read t → tools i t → tools j t

theorem only_reads_added (tools : Tools) (read : Nat → Prop) (g : Group)
    (same : SameChanges tools read g)
    (i t : Nat) (member : g i) (given : Grants tools g t)
    (extra : ¬tools i t) : read t := by
  obtain ⟨j,hj,hjt⟩ := given
  apply Classical.byContradiction
  intro h
  exact extra (same j i t hj member h hjt)

-- A proper subrole uses a subset of the full role's extra tools for a
-- retained job. A cardinality limit on extras is therefore hereditary.
theorem restrict_extras (tools : Tools) (g h : Group) (sub : Subgroup g h)
    (i t : Nat) (extra : Grants tools g t ∧ ¬tools i t) :
    Grants tools h t ∧ ¬tools i t := by
  obtain ⟨⟨j,hj,hjt⟩,missing⟩ := extra
  exact ⟨⟨j, sub j hj, hjt⟩, missing⟩

-- A singleton must fit before looking for a role-count obstruction.
-- Once that is checked, adding one job costs at most one new role.
theorem minimal_obstruction (need : List Nat → Nat) (cap : Nat)
    (empty : need [] = 0)
    (add : ∀ i xs, need (i :: xs) ≤ need xs + 1)
    (jobs : List Nat) (blocked : cap < need jobs)
    (small : ∀ ys, ys.Sublist jobs → ys.length < jobs.length → need ys ≤ cap) :
    need jobs = cap + 1 := by
  cases jobs with
  | nil => omega
  | cons i xs =>
    have h := small xs (.cons i (.refl xs)) (by simp)
    have k := add i xs
    omega

structure Cost where
  first : Nat
  second : Nat
  peak : Nat

def Prefer (a b : Cost) : Prop :=
  a.first < b.first ∨ a.first = b.first ∧
    (a.second < b.second ∨ a.second = b.second ∧ a.peak ≤ b.peak)

def Together (a b : Cost) : Cost :=
  ⟨a.first + b.first, a.second + b.second, max a.peak b.peak⟩

theorem safe_discard (a b c : Cost) (p : Prefer a b) :
    Prefer (Together a c) (Together b c) := by
  unfold Prefer at *
  simp only [Together]
  omega

-- Pairwise compatibility need not imply feasibility. Each of three
-- jobs needs a distinct tool, and may gain at most one other tool.
example : (∀ k : Nat, 1 ≤ k → k ≤ 2 → k - 1 ≤ 1) ∧ ¬ (3 - 1 ≤ (1 : Nat)) := by
  constructor
  · intro k lo hi
    omega
  · omega

-- A collision of two jobs in the count reduction cannot hide an
-- explicit prohibition. Their neighborhoods are compared by job ID.
theorem twins_can_share (forbidden : Nat → Nat → Prop)
    (no_self : ∀ i, ¬ forbidden i i) (i j : Nat)
    (same : ∀ k, forbidden i k ↔ forbidden j k) : ¬ forbidden i j := by
  intro conflict
  exact no_self j ((same j).mp conflict)

-- Consume a fixed class in successive slices, in a fixed ID order.
-- The next consumption begins after the previous one, even when one
-- slice is empty. A trace that consumes the total returns every ID.
def assign : List Nat → List Nat → List Nat
  | _, [] => []
  | ids, amount :: tail => ids.take amount ++ assign (ids.drop amount) tail

theorem recover_ids (ids amounts : List Nat) (all : amounts.sum = ids.length) :
    assign ids amounts = ids := by
  induction amounts generalizing ids with
  | nil =>
    cases ids with
    | nil => rfl
    | cons a xs => simp at all
  | cons n ns ih =>
    simp only [List.sum_cons] at all
    have tail : ns.sum = (ids.drop n).length := by
      rw [List.length_drop]
      omega
    simp only [assign, ih (ids.drop n) tail, List.take_append_drop]

-- A mixed-radix prefix is a smaller state after a nonempty eligible
-- choice. Subtracting a digit and the rest separately gives precisely
-- the integer index used by the dynamic program.
theorem subtract_counts (n chosen rest used radix : Nat)
    (head : chosen ≤ n) (tail : used ≤ rest) :
    n + radix * rest - (chosen + radix * used) =
      n - chosen + radix * (rest - used) := by
  rw [Nat.mul_sub]
  have h := Nat.mul_le_mul_left radix tail
  omega

theorem class_count (jobs totals radix : Nat) :
    jobs < radix → jobs + radix * totals < radix * (totals + 1) := by
  intro h
  rw [Nat.mul_add, Nat.mul_one]
  omega

end Fabric1.Fleet
