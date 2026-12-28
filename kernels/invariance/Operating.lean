import Std

/-!
# Signed operating limits

Integer numerators after clearing positive denominators. The input to this
kernel is a collection of corner margins, not an ODE or a model file. It
does not certify a parser, a compiler, an integrator or a physical plant.
-/
namespace Fabric1.Operating

/-- A finite combination with nonnegative integer coefficients. Clearing
    the denominators of rational interpolation weights has this form. -/
inductive Mixture (leaves : List Int) : Int → Prop where
  | point {x : Int} : x ∈ leaves → Mixture leaves x
  | combine {x y a b : Int} :
      0 ≤ a → 0 ≤ b → Mixture leaves x → Mixture leaves y →
      Mixture leaves (a * x + b * y)

/-- Checking all corners suffices for all such combinations, and every
    failed corner is itself a counterexample. -/
theorem corners (xs : List Int) :
    (∀ x ∈ xs, 0 ≤ x) ↔ (∀ y, Mixture xs y → 0 ≤ y) := by
  constructor
  · intro h y hy
    induction hy with
    | point hx => exact h _ hx
    | combine a b _ _ hx hy => exact Int.add_nonneg (Int.mul_nonneg a hx) (Int.mul_nonneg b hy)
  · intro h x hx
    exact h x (.point hx)

/-- Single affine constraint at q = n/d, with a positive denominator.
    The lower and upper tests use cross-products, so equality is exact. -/
theorem slope (b m n d : Int) (_hd : 0 < d) :
    (0 ≤ b * d + m * n) ↔
      (0 < m → (-b) * d ≤ m * n) ∧
      (m < 0 → (-m) * n ≤ b * d) ∧
      (m = 0 → 0 ≤ b * d) := by
  simp only [Int.neg_mul]
  constructor
  · intro h
    refine ⟨by omega, by omega, ?_⟩
    intro hm
    subst m
    simpa using h
  · rintro ⟨p, q, z⟩
    by_cases hm : m = 0
    · subst m
      simpa using z rfl
    by_cases hp : 0 < m
    · have := p hp
      omega
    · have := q (by omega)
      omega

/-- Positive step from either face is bounded by the opposite face.
    Use inward distance as the coordinate. -/
theorem eulerFace (width rate step : Int) (s : 0 < step) :
    (0 ≤ step * rate ∧ step * rate ≤ width) ↔
      (0 ≤ rate ∧ step * rate ≤ width) := by
  constructor
  · rintro ⟨h,upper⟩
    refine ⟨?_, upper⟩
    by_cases hr : rate < 0
    · have := Int.mul_neg_of_pos_of_neg s hr
      omega
    · omega
  · rintro ⟨h,upper⟩
    exact ⟨Int.mul_nonneg (by omega) h, upper⟩

/-- Cooling fixture. The two rack minima are 28.8 q − 32.4 and
    14.4 q − 15.84. The common return minimum is 72 − 54 q.
    Multiply by positive denominators and remove common factors. -/
def meets (n d : Int) : Prop :=
  d ≤ 2*n ∧ n ≤ 2*d ∧ 288*n ≥ 324*d ∧ 1440*n ≥ 1584*d ∧ 72*d ≥ 54*n

theorem fixture (n d : Int) (_hd : 0 < d) :
    meets n d ↔ (9*d ≤ 8*n ∧ 3*n ≤ 4*d) := by
  unfold meets
  omega

/-- With ambient rise 5.25, the common bound becomes 60.75 − 54 q. -/
theorem singleton (n d : Int) (hd : 0 < d) :
    (meets n d ∧ 6075*d ≥ 5400*n) ↔ 8*n = 9*d := by
  rw [fixture n d hd]
  omega

/-- With ambient rise 5.5, two constraints alone force a conflict. -/
theorem tooHot (n d : Int) (hd : 0 < d) :
    ¬ (288*n ≥ 324*d ∧ 585*d ≥ 540*n) := by
  omega

example : meets 6 5 := by unfold meets; omega
example : ¬ meets 3 2 := by unfold meets; omega

end Fabric1.Operating
