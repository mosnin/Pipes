import Mathlib.Algebra.Order.Ring.Basic
import Mathlib.Tactic.Linarith
import Mathlib.Tactic.Ring

/-!
# Waiting before a handoff

This is the composition step of the switching argument. The matrix
inequalities and the continuous flow law supply its hypotheses. A run
need only satisfy the indicated transitions. No minimum length or cycle
bound is used. Resets and differing regime choices between the two
trajectories fall outside this model.
-/

namespace Fabric1.Handoff

variable {R : Type*} [CommRing R] [LinearOrder R] [IsStrictOrderedRing R]
variable {S X : Type*}

structure Protection (S X R : Type*) [CommRing R] [LinearOrder R] where
  edge : S → S → Prop
  hold : S → R
  energy : S → X → R
  flow : S → R → X → X
  q : R
  wait_nonneg : ∀ i, 0 ≤ hold i
  q0 : 0 ≤ q
  q1 : q < 1
  positive : ∀ i x, 0 ≤ energy i x
  compose : ∀ i a b x, 0 ≤ a → 0 ≤ b → flow i (a+b) x = flow i a (flow i b x)
  inside : ∀ i t x, 0 ≤ t → energy i (flow i t x) ≤ energy i x
  transfer : ∀ i j x, edge i j → energy j (flow i (hold i) x) ≤ q * energy i x

variable (C : Protection S X R)

theorem longer {i j : S} {t : R} (x : X) (e : C.edge i j) (h : C.hold i ≤ t) :
    C.energy j (C.flow i t x) ≤ C.q * C.energy i x := by
  have ht : 0 ≤ t - C.hold i := sub_nonneg.mpr h
  have add : C.hold i + (t - C.hold i) = t := by ring
  have f := C.compose i (C.hold i) (t - C.hold i) x (C.wait_nonneg i) ht
  rw [add] at f
  rw [f]
  exact le_trans (C.transfer i j _ e) (mul_le_mul_of_nonneg_left (C.inside i _ x ht) C.q0)

inductive Run (C : Protection S X R) (start : S) (x : X) : ℕ → S → X → Prop where
  | begin : Run C start x 0 start x
  | handoff {n : ℕ} {i j : S} {y : X} {t : R} :
      Run C start x n i y → C.edge i j → C.hold i ≤ t →
      Run C start x (n+1) j (C.flow i t y)

theorem sequence {i j : S} {x y : X} {n : ℕ} (run : Run C i x n j y) :
    C.energy j y ≤ C.q^n * C.energy i x := by
  induction run with
  | begin => simp
  | handoff _ e h ih =>
      apply le_trans (longer C _ e h)
      apply le_trans (mul_le_mul_of_nonneg_left ih C.q0)
      exact le_of_eq (by ring)

theorem between {i j : S} {x y : X} {n : ℕ} {t : R}
    (run : Run C i x n j y) (ht : 0 ≤ t) :
    C.energy j (C.flow j t y) ≤ C.q^n * C.energy i x :=
  le_trans (C.inside j t y ht) (sequence C run)

-- If a bad word remains legal at k-1, it also remains legal at every
-- smaller integer floor. This makes a certified k minimal on that grid.
theorem first_tick {safe : ℕ → Prop} (monotone : ∀ i j, i ≤ j → safe i → safe j)
    {k : ℕ} (h : safe (k+1)) (bad : ¬safe k) :
    safe (k+1) ∧ ∀ n, safe n → k+1 ≤ n := by
  refine ⟨h, ?_⟩
  intro n ok
  exact Nat.lt_of_not_ge (fun hle => bad (monotone n k hle ok))

#print axioms sequence
#print axioms between
#print axioms first_tick

end Fabric1.Handoff
