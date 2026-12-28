import Mathlib.Algebra.Order.Ring.Basic
import Mathlib.Tactic.Linarith
import Mathlib.Tactic.Ring

/-!
# Exact threshold for the Fleet dispatcher example

The operation u = 1 + s represents a unit response stage on a mode s.
The two regions each apply three stages. Eliminating their internal
coordinates gives two simultaneous equations for the two queue amplitudes.
The proof starts at those equations. It checks the determinant, cancellation
of the common signal, and the open-left-half-plane condition on the coupled
cubic. The root existence hypotheses apply to the real numbers. Nothing is
assumed about a browser, a matrix extractor, a numerical method or a fleet.
-/

namespace Fabric1.Stability

section Feedback
variable {K : Type*} [CommRing K]

theorem determinant (u g : K) :
    (2*u^3+g)*(2*u^3+g)-g*g = 4*u^3*(u^3+g) := by ring

theorem common_and_difference (u g east west : K)
    (a : (2*u^3+g)*east + g*west = 0)
    (b : g*east + (2*u^3+g)*west = 0) :
    2*(u^3+g)*(east+west) = 0 ∧ 2*u^3*(east-west) = 0 := by
  constructor
  · calc
      _ = ((2*u^3+g)*east+g*west) + (g*east+(2*u^3+g)*west) := by ring
      _ = 0 := by rw [a, b, add_zero]
  · calc
      _ = ((2*u^3+g)*east+g*west) - (g*east+(2*u^3+g)*west) := by ring
      _ = 0 := by rw [a, b, sub_zero]
end Feedback

section Roots
variable {R : Type*} [CommRing R] [LinearOrder R] [IsStrictOrderedRing R]

/-- Real and imaginary parts of (1 + x + iy)^3 + gain = 0. -/
def root (gain x y : R) : Prop :=
  (1+x)^3 - 3*(1+x)*y^2 + gain = 0 ∧
  y * (3*(1+x)^2-y^2) = 0

def decays (gain : R) : Prop := ∀ x y, root gain x y → x < 0

private theorem cube_ge (x : R) (h : 1 ≤ x) : 1 ≤ x^3 := by
  have h₂ : 1 ≤ x^2 := by nlinarith [sq_nonneg (x-1)]
  nlinarith [mul_nonneg (sub_nonneg.mpr h) (sub_nonneg.mpr h₂)]

private theorem ge_cube (x : R) (h : 1 ≤ x^3) : 1 ≤ x := by
  by_contra! bad
  have h₂ : 0 < x^2+x+1 := by nlinarith [sq_nonneg (2*x+1)]
  nlinarith [mul_pos (sub_pos.mpr bad) h₂]

/-- Sufficiency has no additional hypotheses on square or cube roots. -/
theorem strict {g : R} (lo : -1 < g) (hi : g < 8) : decays g := by
  intro x y h
  obtain ⟨rePart, imPart⟩ := h
  by_contra! hx
  have h₃ := cube_ge (1+x) (by linarith)
  rcases mul_eq_zero.mp imPart with hy | eq
  · rw [hy] at rePart
    nlinarith
  · have key : y^2 = 3*(1+x)^2 := by linarith
    rw [key] at rePart
    nlinarith

omit [LinearOrder R] [IsStrictOrderedRing R] in
/-- Beyond the upper boundary the in-phase cubic has a nondecaying pair. -/
theorem upper_mode (m t : R) (ht : t^2=3) :
    root (8*m^3) (m-1) (t*m) := by
  unfold root
  rw [mul_pow, ht]
  constructor <;> ring

omit [LinearOrder R] [IsStrictOrderedRing R] in
theorem lower_mode (m : R) : root (-m^3) (m-1) 0 := by
  unfold root
  constructor <;> ring

theorem exact_window (g : R) (lower : ∃ m : R, m^3 = -g)
    (upper : ∃ m : R, 8*m^3 = g) (sqrt3 : ∃ t : R, t^2=3) :
    decays g ↔ -1 < g ∧ g < 8 := by
  refine ⟨?_, fun ⟨lo, hi⟩ => strict lo hi⟩
  intro stable
  constructor
  · obtain ⟨m, hm⟩ := lower
    have h := lower_mode m
    rw [hm, neg_neg] at h
    have hn := stable _ _ h
    by_contra! hlow
    have := ge_cube m (by linarith)
    linarith
  · obtain ⟨m, hm⟩ := upper
    obtain ⟨t, ht⟩ := sqrt3
    have h := upper_mode m t ht
    rw [hm] at h
    have hn := stable _ _ h
    by_contra! hhigh
    have := ge_cube m (by linarith)
    linarith

/-- Freezing one region halves the gain. The default region decays
    while the complete system has a mode with strictly positive real part. -/
theorem fleet (cube : ∃ m : R, 8*m^3=10) (sqrt3 : ∃ t : R, t^2=3) :
    decays (5:R) ∧ (∃ x y : R, 0 < x ∧ root 10 x y) := by
  refine ⟨strict (by norm_num) (by norm_num), ?_⟩
  obtain ⟨m, hm⟩ := cube
  obtain ⟨t, ht⟩ := sqrt3
  have ha := ge_cube m (by linarith)
  have hne : m ≠ 1 := by
    intro one
    rw [one] at hm
    norm_num at hm
  have h := upper_mode m t ht
  rw [hm] at h
  exact ⟨m-1,t*m,sub_pos.mpr (lt_of_le_of_ne ha (Ne.symm hne)),h⟩

end Roots
#print axioms exact_window
#print axioms fleet
end Fabric1.Stability
