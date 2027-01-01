import Std

/-!
# Mixed clocks on an exact lattice

A positive rational step for each model can be expressed using a common
integer denominator. The numerators are p and c. A refinement subdivides
each interval into i and j parts respectively. This proof concerns exact
intervals and signed amounts. It makes no claim about floating point,
adaptive integration, discontinuities or the completeness of signal models.
-/
namespace Fabric1.Clock

def Aligned (p c i j : Nat) : Prop := 0 < i ∧ 0 < j ∧ p * j = c * i

theorem common (p c : Nat) (hp : 0 < p) (hc : 0 < c) :
    Aligned p c (p / p.gcd c) (c / p.gcd c) := by
  let g := p.gcd c
  have pos : 0 < g := Nat.gcd_pos_of_pos_left c hp
  have left : g ∣ p := Nat.gcd_dvd_left p c
  have right : g ∣ c := Nat.gcd_dvd_right p c
  refine ⟨Nat.div_pos (Nat.le_of_dvd hp left) pos, Nat.div_pos (Nat.le_of_dvd hc right) pos, ?_⟩
  calc
    p * (c / g) = (g * (p / g)) * (c / g) :=
      congrArg (· * (c / g)) (Nat.mul_div_cancel' left).symm
    _ = (g * (c / g)) * (p / g) := Nat.mul_right_comm _ _ _
    _ = c * (p / g) := congrArg (· * (p / g)) (Nat.mul_div_cancel' right)

-- This also rules out a smaller refinement that uses a fractional quantum.
theorem every_refinement {p c i j : Nat} (hp : 0 < p) (a : Aligned p c i j) :
    (p / p.gcd c) ∣ i := by
  have ip : p ∣ i * p := Nat.dvd_mul_left p i
  have ic : p ∣ i * c := by
    rw [Nat.mul_comm i, ← a.2.2]
    exact Nat.dvd_mul_right p j
  have d := Nat.dvd_gcd ip ic
  rw [Nat.gcd_mul_left, Nat.mul_comm i] at d
  exact (Nat.div_dvd_iff_dvd_mul (Nat.gcd_dvd_left p c) (Nat.gcd_pos_of_pos_left c hp)).mpr d

theorem coarsest {p c i j : Nat} (hp : 0 < p) (hc : 0 < c) (a : Aligned p c i j) :
    p / p.gcd c ≤ i ∧ c / p.gcd c ≤ j := by
  have swapped : Aligned c p j i := ⟨a.2.1, a.1, a.2.2.symm⟩
  have right := every_refinement hc swapped
  rw [Nat.gcd_comm] at right
  exact ⟨Nat.le_of_dvd a.1 (every_refinement hp a), Nat.le_of_dvd a.2.1 right⟩

theorem exceeds_budget {p c n limit : Nat} (hp : 0 < p) (hc : 0 < c)
    (over : limit < n * (p / p.gcd c)) :
    ∀ i j, Aligned p c i j → limit < n * i := by
  intro i j a
  exact Nat.lt_of_lt_of_le over (Nat.mul_le_mul_left n (coarsest hp hc a).1)

-- Each old boundary remains exactly on the new lattice.
theorem boundary (p c k : Nat) :
    (k * (p / p.gcd c)) * p.gcd c = k * p := by
  rw [Nat.mul_assoc, Nat.div_mul_cancel (Nat.gcd_dvd_left p c)]

-- For an equality of u source units and v target units the new rate is
-- r * u / v and the new duration is t * v / u. The equation is written
-- with denominators cleared so it applies equally to signed increments.
theorem amount (r t u v : Int) :
    (r * u) * (t * v) = (r * t) * (u * v) := by
  rw [Int.mul_assoc, ← Int.mul_assoc u, Int.mul_comm u t, Int.mul_assoc t, Int.mul_assoc]

def total (xs : List (Int × Int)) : Int :=
  match xs with
  | [] => 0
  | (r, t) :: rest => r * t + total rest

theorem accumulated (xs : List (Int × Int)) (u v : Int) :
    total (xs.map fun (r,t) => (r * u, t * v)) = total xs * (u * v) := by
  induction xs with
  | nil => simp [total]
  | cons pair rest ih =>
    obtain ⟨r, t⟩ := pair
    simp only [List.map_cons, total, amount r t u v, ih, Int.add_mul]

example : Aligned 60 90 2 3 := by
  unfold Aligned
  decide
example : ¬ Aligned 60 90 1 1 := by
  unfold Aligned
  decide
example : ∀ i j, Aligned 60 90 i j → 239 < 120 * i :=
  exceeds_budget (by decide) (by decide) (by decide)

#print axioms common
#print axioms every_refinement
#print axioms coarsest
#print axioms exceeds_budget
#print axioms boundary
#print axioms amount
#print axioms accumulated

end Fabric1.Clock
