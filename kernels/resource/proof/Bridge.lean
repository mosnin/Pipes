import Upgrade
import Receipt

/-!
  Tie a standalone resource file to both checked Pion extractions. The
  Pion operation acts on signed 32-bit inputs and may return -1. The
  standalone model uses unbounded natural numbers for intermediate sums.
  This translation is exact even when a subtree alone exceeds Int32.
-/
open Aeneas Aeneas.Std PionLean.Sem
noncomputable section
namespace Fabric1.Receipt

def narrow (n : Nat) : Std.I32 :=
  if h : n ≤ 2147483647 then
    I32.ofIntCore (Int.ofNat n) (by
      change -(2^31 : Int) ≤ (n : Int) ∧ (n : Int) < 2^31
      omega)
  else 0#i32

theorem narrow_ok (n : Nat) (h : n ≤ 2147483647) : (narrow n).val = (n : Int) := by
  unfold narrow
  rw [dite_eq_left h]
  exact I32.ofInt_val_eq _

def encode : Tree → Reservation
  | .amount n => .leaf (narrow n)
  | .missing => .leaf 0#i32
  | .both a b => .group false (encode a) (encode b)
  | .choice a b => .group true (encode a) (encode b)

theorem encoded_demand (t : Tree) (ok : valid t = true) :
    demand (encode t) = (peak t : Int) := by
  induction t with
  | missing => rfl
  | amount n =>
    exact narrow_ok n (of_decide_eq_true ok)
  | both a b l r =>
    simp only [valid, Bool.and_eq_true] at ok
    rw [encode, demand, l ok.1, r ok.2, peak]
    simp [pair, required]
  | choice a b l r =>
    simp only [valid, Bool.and_eq_true] at ok
    rw [encode, demand, l ok.1, r ok.2, peak]
    simp [pair, required]

theorem installed (t : Tree) (cap : Nat) (ok : valid t = true)
    (k : cap ≤ 2147483647) :
    (∃ x, check (narrow cap) (encode t) = Result.ok x ∧ 0 ≤ x.val) ↔
      Fits t cap := by
  rw [feasible_iff, encoded_demand t ok, narrow_ok cap k, fits_iff]
  omega

theorem candidate (t : Tree) (cap : Nat) (ok : valid t = true)
    (k : cap ≤ 2147483647) :
    (∃ x, Upgrade.fold (narrow cap) (encode t) = pure x ∧ 0 ≤ x.val) ↔
      Fits t cap :=
  (Upgrade.same_decision _ _).trans (installed t cap ok k)


theorem fit_inputs {q : Nat} (hq : q ≤ 2147483647) {a b : Tree}
    (h : Assign q a b) (ok : valid a = true) : valid b = true := by
  induction h with
  | keep => exact ok
  | provide n h => exact decide_eq_true (Nat.le_trans h hq)
  | both _ _ l r | choice _ _ l r =>
    simp only [valid, Bool.and_eq_true] at ok ⊢
    exact ⟨l ok.1, r ok.2⟩

/-- Run either bounded reduction on the all-at-ceiling assignment.
    A nonnegative result is equivalent to fitting every permitted
    independent assignment and every declared exclusive schedule. -/
theorem robust (t : Tree) (cap q : Nat) (ok : valid t = true)
    (k : cap ≤ 2147483647) (hq : q ≤ 2147483647) :
    ((∃ x, check (narrow cap) (encode (fill q t)) = Result.ok x ∧ 0 ≤ x.val) ↔
      Covers t cap q) ∧
    ((∃ x, Upgrade.fold (narrow cap) (encode (fill q t)) = pure x ∧ 0 ≤ x.val) ↔
      Covers t cap q) := by
  have v := fit_inputs hq (reaches t (Nat.le_refl q)) ok
  rw [installed _ _ v k, candidate _ _ v k, fits_iff, covers_iff]
  exact ⟨Iff.rfl, Iff.rfl⟩

#print axioms robust
#print axioms encoded_demand
#print axioms installed
#print axioms candidate
end Fabric1.Receipt
end
