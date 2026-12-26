import FabricCapacity.Funs

/- Proof over pionc's extraction of the Fabric1 resource combiner.
   The interpretation below uses unbounded integers. A branch either
   consumes the peak of its children or reserves their simultaneous sum.
   The sentinel -1 propagates invalid or unaffordable reservations. -/
open Aeneas Aeneas.Std Result

namespace Fabric1

def required (x y : Int) (exclusive : Bool) : Int :=
  if exclusive then max x y else x + y

def bound (limit n : Int) : Int :=
  if 0 ≤ n ∧ n ≤ limit then n else -1

def pair (x y : Int) (exclusive : Bool) : Int :=
  if x < 0 ∨ y < 0 then -1 else required x y exclusive

private theorem no_wrap (n : Int) (hn : 0 ≤ n) (hm : n ≤ 2147483647) :
    n.bmod (2 ^ 32) = n := by
  apply Int.bmod_eq_of_le_mul_two <;> norm_num <;> omega

/-- All inputs, including both Int32 endpoints and invalid nested reservations.
    Establish safe ranges *before* reasoning about each wrapping operation. -/
theorem combine_exact (cap x y : Std.I32) (exclusive : Bool) :
    ∃ v, fabric_capacity.combine cap x y exclusive = ok v ∧
      v.val = bound cap.val (pair x.val y.val exclusive) := by
  have hz : (0#i32 : Std.I32).val = 0 := by simp
  have hb : cap.val ≤ 2147483647 := by scalar_tac
  have hn : ((-1)#i32 : Std.I32).val = -1 := by simp
  unfold fabric_capacity.combine
  simp only [Bool.or_eq_true, decide_eq_true_eq]
  split
  · next h =>
    change ((x.val < (0#i32 : Std.I32).val ∨ y.val < (0#i32 : Std.I32).val) ∨ cap.val < x.val) ∨ cap.val < y.val at h
    refine ⟨_, rfl, ?_⟩
    rw [hn]
    cases exclusive <;> simp only [pair, bound, required, Bool.false_eq_true, ↓reduceIte] <;>
      split_ifs <;> omega
  · next h =>
    change ¬ (((x.val < (0#i32 : Std.I32).val ∨ y.val < (0#i32 : Std.I32).val) ∨ cap.val < x.val) ∨ cap.val < y.val) at h
    have valid : ¬ (x.val < 0 ∨ y.val < 0) := by omega
    rw [pair, ite_eq_right valid]
    cases exclusive
    · have hd : (Pion.I32.sub cap x).val = cap.val - x.val := by
        rw [Pion.I32.sub, Std.I32.wrapping_sub_val_eq]
        exact no_wrap _ (by omega) (by omega)
      simp only [required, Bool.false_eq_true, ↓reduceIte]
      split
      · next above =>
        change (Pion.I32.sub cap x).val < y.val at above
        exact ⟨_, rfl, by rw [hn, bound, ite_eq_right (by omega)]⟩
      · next fits =>
        change ¬ (Pion.I32.sub cap x).val < y.val at fits
        refine ⟨_, rfl, ?_⟩
        rw [bound, ite_eq_left (by omega), Pion.I32.add, Std.I32.wrapping_add_val_eq]
        exact no_wrap _ (by omega) (by omega)
    · simp only [required, ↓reduceIte]
      have hmax : bound cap.val (max x.val y.val) = max x.val y.val := by
        unfold bound
        exact ite_eq_left ⟨le_trans (by omega : 0 ≤ x.val) (le_max_left _ _), max_le (by omega) (by omega)⟩
      rw [hmax]
      split
      · next hge =>
        change y.val ≤ x.val at hge
        exact ⟨_, rfl, (max_eq_left hge).symm⟩
      · next hlt =>
        change ¬ y.val ≤ x.val at hlt
        exact ⟨_, rfl, (max_eq_right (by omega)).symm⟩

/-- Passing a bounded summary to a parent is exact because resource
    requirements are nonnegative and each valid pair dominates both children. -/
theorem collapse (c x y : Int) (exclusive : Bool) :
    bound c (pair (bound c x) (bound c y) exclusive) = bound c (pair x y exclusive) := by
  cases exclusive <;>
    simp only [bound, pair, required, Bool.false_eq_true, ↓reduceIte] <;>
    split_ifs <;> omega

inductive Reservation where
  | leaf (units : Std.I32)
  | group (exclusive : Bool) (left right : Reservation)

def demand : Reservation → Int
  | .leaf amount => amount.val
  | .group flag left right => pair (demand left) (demand right) flag

def check (cap : Std.I32) : Reservation → Result Std.I32
  | .leaf amount => fabric_capacity.combine cap 0#i32 amount false
  | .group flag left right => do
    let l ← check cap left
    let r ← check cap right
    fabric_capacity.combine cap l r flag

/-- Structural induction over every finite reservation tree. Unrestricted
    depth in the theorem does not remove application-level quotas. -/
theorem nested_exact (cap : Std.I32) (tree : Reservation) :
    ∃ v, check cap tree = ok v ∧ v.val = bound cap.val (demand tree) := by
  induction tree with
  | leaf units =>
    obtain ⟨v, h, hv⟩ := combine_exact cap 0#i32 units false
    refine ⟨v, h, ?_⟩
    have hz : (0#i32 : Std.I32).val = 0 := by simp
    rw [hv, hz]
    simp only [bound, pair, demand, required, Bool.false_eq_true, ↓reduceIte]
    split_ifs <;> omega
  | group flag left right l r =>
    obtain ⟨x, hx, xv⟩ := l
    obtain ⟨y, hy, yv⟩ := r
    obtain ⟨v, hv, eq⟩ := combine_exact cap x y flag
    refine ⟨v, ?_, ?_⟩
    · simp only [check, hx, hy, bind_ok]
      exact hv
    · rw [eq, xv, yv, collapse, demand]

theorem feasible_iff (cap : Std.I32) (tree : Reservation) :
    (∃ v, check cap tree = ok v ∧ 0 ≤ v.val) ↔
    0 ≤ demand tree ∧ demand tree ≤ cap.val := by
  obtain ⟨v, hv, eq⟩ := nested_exact cap tree
  constructor
  · rintro ⟨w, hw, pos⟩
    rw [hv] at hw
    have vw := Result.ok_injective hw
    rw [← vw, eq, bound] at pos
    split at pos <;> omega
  · intro h
    exact ⟨v, hv, by rw [eq, bound, ite_eq_left h]; exact h.1⟩

/-- A common integral divisor can shrink currency amounts for the I32
    operation. Only the budget is rounded down. This result assumes the
    independently checked exact total of a route, excluding skipped tasks. -/
theorem scaled_feasible_iff (cap : Std.I32) (tree : Reservation)
    (scale total budget : Int) (hs : 0 < scale) (hp : 0 ≤ total)
    (ht : total = demand tree * scale) (hc : cap.val = budget / scale) :
    (∃ v, check cap tree = ok v ∧ 0 ≤ v.val) ↔ total ≤ budget := by
  have hn : 0 ≤ demand tree := by
    by_contra h
    have neg := mul_neg_of_neg_of_pos (lt_of_not_ge h) hs
    omega
  rw [feasible_iff, hc, and_iff_right hn, Int.le_ediv_iff_mul_le hs, ← ht]

#print axioms scaled_feasible_iff

#print axioms combine_exact
#print axioms nested_exact
#print axioms feasible_iff

end Fabric1
