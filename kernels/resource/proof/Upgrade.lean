import Capacity
import Px.FabricCapacity

/- A translation check for the two Pion extractions. The previous combiner
   returns a Result. Pion 0.4.2 extracts an interaction tree, including the
   typed entry point with an integer selector. Equality to pure rules out
   additional observable events inside this model. -/
open Aeneas Aeneas.Std Result PionLean.Sem

noncomputable section
namespace Fabric1.Upgrade

/-- Agreement is conditional on the old function returning a value.
    combine_exact establishes that premise for every input. -/
theorem pair_agrees (cap x y v : Std.I32) (flag : Bool)
    (old : fabric_capacity.combine cap x y flag = ok v) :
    Px.fabric_capacity.combine cap x y flag = pure v := by
  unfold fabric_capacity.combine at old
  unfold Px.fabric_capacity.combine
  simp only [Bool.or_eq_true, decide_eq_true_eq] at old ⊢
  split
  · next bad =>
    rw [ite_eq_left bad] at old
    rw [← Result.ok_injective old]
  · next ready =>
    rw [ite_eq_right ready] at old
    rw [← Result.ok_injective old]

/-- The integer entry point treats exactly 1 as exclusive. This statement
    includes callers passing a selector outside the conventional 0 and 1. -/
theorem exported_exact (cap x y selector : Std.I32) :
    ∃ v, Px.fabric_capacity.capacity cap x y selector = pure v ∧
      v.val = bound cap.val (pair x.val y.val (selector == 1#i32)) := by
  obtain ⟨v, h, hv⟩ := combine_exact cap x y (selector == 1#i32)
  refine ⟨v, ?_, hv⟩
  unfold Px.fabric_capacity.capacity
  rw [pair_agrees cap x y v _ h]

/-- The generated program table resolves the public symbol to this wrapper. -/
theorem symbol_lookup :
    Px.fabric_capacity.table "ext:fabric_capacity::capacity" =
      some Px.fabric_capacity.capacity.code := by
  rfl

private theorem decode_input (x : Std.I32) :
    decodeM Std.I32 (Codec.encode x) = pure x := by
  simp only [decodeM, Codec.decode_encode]

/-- A call by name through the extracted table with any four encoded I32
    values. The result is encoded again without additional effects. -/
theorem code_exact (cap x y selector : Std.I32) :
    ∃ f v, Px.fabric_capacity.table "ext:fabric_capacity::capacity" = some f ∧
      f [] [Codec.encode cap, Codec.encode x, Codec.encode y, Codec.encode selector] =
        pure (Codec.encode (v : Std.I32)) ∧
      v.val = bound cap.val (pair x.val y.val (selector == 1#i32)) := by
  obtain ⟨v, h, hv⟩ := exported_exact cap x y selector
  refine ⟨Px.fabric_capacity.capacity.code, v, symbol_lookup, ?_, hv⟩
  rw [Px.fabric_capacity.capacity.code]
  simp only [decode_input, pionM_pure_bind, h]
  exact liftVal_pure v

/-- Wrong arity or a nonempty closure environment is a type error in
    the extraction. This says nothing about misuse of the native ABI. -/
theorem wrong_shape (env args : List Val)
    (bad : env ≠ [] ∨ args.length ≠ 4) :
    Px.fabric_capacity.capacity.code env args = ubE .typeError := by
  cases env with
  | cons => rfl
  | nil =>
    cases args with
    | nil => rfl
    | cons _ xs =>
      cases xs with
      | nil => rfl
      | cons _ ys =>
        cases ys with
        | nil => rfl
        | cons _ zs =>
          cases zs with
          | nil => rfl
          | cons _ rest =>
            cases rest with
            | nil => exact False.elim (bad.elim (fun h => h rfl) (fun h => h rfl))
            | cons => rfl

def encodeFlag (flag : Bool) : Std.I32 := if flag then 1#i32 else 0#i32

private theorem decode_flag (flag : Bool) : (encodeFlag flag == 1#i32) = flag := by
  cases flag <;> rfl

theorem exported_agrees (cap x y v : Std.I32) (flag : Bool)
    (old : fabric_capacity.combine cap x y flag = ok v) :
    Px.fabric_capacity.capacity cap x y (encodeFlag flag) = pure v := by
  unfold Px.fabric_capacity.capacity
  rw [decode_flag, pair_agrees cap x y v flag old]

def fold (cap : Std.I32) : Reservation → PionM Std.I32
  | .leaf amount => Px.fabric_capacity.capacity cap 0#i32 amount (encodeFlag false)
  | .group flag left right => do
    let x ← fold cap left
    let y ← fold cap right
    Px.fabric_capacity.capacity cap x y (encodeFlag flag)

/-- At every internal boundary the old result and the new pure return
    agree, including the sentinel for an invalid child. -/
theorem nested_agrees (cap : Std.I32) (tree : Reservation) (v : Std.I32)
    (old : check cap tree = ok v) : fold cap tree = pure v := by
  induction tree generalizing v with
  | leaf amount =>
    exact exported_agrees cap 0#i32 amount v false old
  | group flag left right l r =>
    obtain ⟨x, hx, _⟩ := nested_exact cap left
    obtain ⟨y, hy, _⟩ := nested_exact cap right
    simp only [check, hx, hy, bind_ok] at old
    simp only [fold, l x hx, r y hy, pionM_pure_bind]
    exact exported_agrees cap x y v flag old

theorem nested_result (cap : Std.I32) (tree : Reservation) :
    ∃ v, check cap tree = ok v ∧ fold cap tree = pure v ∧
      v.val = bound cap.val (demand tree) := by
  obtain ⟨v, h, hv⟩ := nested_exact cap tree
  exact ⟨v, h, nested_agrees cap tree v h, hv⟩

theorem same_decision (cap : Std.I32) (tree : Reservation) :
    (∃ v, fold cap tree = pure v ∧ 0 ≤ v.val) ↔
    (∃ v, check cap tree = ok v ∧ 0 ≤ v.val) := by
  constructor
  · rintro ⟨w, hw, pos⟩
    obtain ⟨v, h, hv, _⟩ := nested_result cap tree
    have eq : v = w := Aeneas.Data.Coinductive.ret_inj.mp (hv.symm.trans hw)
    exact ⟨v, h, eq.symm ▸ pos⟩
  · rintro ⟨v, h, nonnegative⟩
    exact ⟨v, nested_agrees cap tree v h, nonnegative⟩

theorem scaled_decision (cap : Std.I32) (tree : Reservation)
    (scale total budget : Int) (hs : 0 < scale) (hp : 0 ≤ total)
    (ht : total = demand tree * scale) (hc : cap.val = budget / scale) :
    (∃ v, fold cap tree = pure v ∧ 0 ≤ v.val) ↔ total ≤ budget :=
  (same_decision cap tree).trans
    (scaled_feasible_iff cap tree scale total budget hs hp ht hc)

#print axioms pair_agrees
#print axioms exported_exact
#print axioms symbol_lookup
#print axioms code_exact
#print axioms wrong_shape
#print axioms exported_agrees
#print axioms nested_agrees
#print axioms nested_result
#print axioms same_decision
#print axioms scaled_decision

end Fabric1.Upgrade
end
