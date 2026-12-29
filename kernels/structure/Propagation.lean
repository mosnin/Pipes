import Std

/-!
# Feedback propagation

Theorems about comparison steps, outward rounding, normalization, return
factors, the one-row update and shared thresholds. Time series identities
and their convergence are analytic assumptions of the application. This
file does not verify the ODE compiler or the TypeScript implementation.
-/
namespace Propagation

variable {I : Type}

def Below (x y : I → Rat) := ∀ i, x i ≤ y i

def orbit (step : (I → Rat) → I → Rat) : Nat → I → Rat
  | 0 => fun _ => 0
  | k + 1 => step (orbit step k)

variable (step : (I → Rat) → I → Rat)
  (mono : ∀ x y, Below x y → Below (step x) (step y))
  (base : Below (fun _ => 0) (step fun _ => 0))
  (r : I → Rat) (positive : Below (fun _ => 0) r) (fixed : step r = r)

include mono base in
theorem increasing (k : Nat) : Below (orbit step k) (orbit step (k+1)) := by
  induction k with
  | zero => exact base
  | succ k ih => exact mono _ _ ih

include mono positive fixed in
theorem bounded (k : Nat) : Below (orbit step k) r := by
  induction k with
  | zero => exact positive
  | succ k ih =>
    have h := mono _ _ ih
    rw [fixed] at h
    exact h

/- A row that is monotone on the comparison box and fixed at r
bounds any sequence dominated by its next step. -/
include mono fixed in
theorem dominated (z : Nat → I → Rat) (initial : Below (z 0) r)
    (next : ∀ k, Below (z (k+1)) (step (z k))) (k : Nat) : Below (z k) r := by
  induction k with
  | zero => exact initial
  | succ k ih =>
    have h := mono _ _ ih
    rw [fixed] at h
    exact fun i => Rat.le_trans (next k i) (h i)

theorem mul_bounds {lo x hi l y h : Rat}
    (a : 0 ≤ lo) (b : lo ≤ x) (c : x ≤ hi) (d : 0 ≤ l) (e : l ≤ y) (f : y ≤ h) :
    lo*l ≤ x*y ∧ x*y ≤ hi*h := by
  constructor
  · exact Rat.le_trans (Rat.mul_le_mul_of_nonneg_left e a)
      (Rat.mul_le_mul_of_nonneg_right b (Rat.le_trans d e))
  · exact Rat.le_trans (Rat.mul_le_mul_of_nonneg_left f (Rat.le_trans a b))
      (Rat.mul_le_mul_of_nonneg_right c (Rat.le_trans d (Rat.le_trans e f)))

/-- For a remaining nonnegative tail of a series whose successive
ratios are bounded by q, enclose the whole remainder. -/
theorem tail_bound (q next tail : Rat) (lt : q < 1)
    (rest : tail ≤ next + q * tail) : tail ≤ next / (1-q) := by
  rw [← Rat.not_lt, Rat.div_lt_iff (by grind : 0 < 1-q)]
  grind

/-- Quadrant-aware division of bounded sums, including the tail. -/
theorem ratio_bound (n d l h u v : Rat) (pos : 0 < u)
    (p : 0 ≤ l) (a : l ≤ n) (b : n ≤ h) (c : u ≤ d) (e : d ≤ v) :
    l/v ≤ n/d ∧ n/d ≤ h/u := by
  have pd : 0 < d := by grind
  have pv : 0 < v := by grind
  have pn : 0 ≤ n/d := by
    rw [← Rat.not_lt, Rat.div_lt_iff pd]
    grind
  have equal : n/d * d = n := Rat.div_mul_cancel (by grind)
  constructor
  · rw [← Rat.not_lt, Rat.lt_div_iff pv]
    have := Rat.mul_le_mul_of_nonneg_left e pn
    grind
  · rw [← Rat.not_lt, Rat.div_lt_iff pos]
    have := Rat.mul_le_mul_of_nonneg_left c pn
    grind

theorem upper_time {load : Type} (value : load → Rat → Rat) (bound : Rat → Rat)
    (order : ∀ t u, t ≤ u → bound t ≤ bound u)
    (dominates : ∀ b t, value b t ≤ bound t)
    (a limit : Rat) (safe : bound a ≤ limit) :
    ∀ b t, t ≤ a → value b t ≤ limit := by
  exact fun b t h => Rat.le_trans (dominates b t) (Rat.le_trans (order t a h) safe)

theorem crossing {load : Type} (value : load → Rat → Rat) (bound : Rat → Rat)
    (order : ∀ t u, t ≤ u → bound t ≤ bound u)
    (dominates : ∀ b t, value b t ≤ bound t)
    (a t limit : Rat) (safe : bound a ≤ limit)
    (witness : load) (hit : limit < value witness t) : a < t := by
  have hold := upper_time value bound order dominates a limit safe witness t
  grind

/-- If one column g of the inverse gives response to a single input,
then moving the affected row by d changes the solution only along g.
These are the scalar component identities from the two matrix products. -/
theorem one_row (rhs indicator relief loop t shift : Rat)
    (equation : shift * (1 + t * loop) = t * relief) :
    rhs - shift * indicator + t * (relief - shift * loop) * indicator = rhs := by
  have h : shift = t * (relief - shift * loop) := by grind
  rw [← h]
  grind

theorem exact_shift (relief loop t : Rat) (h : 0 ≤ t) (d : 0 ≤ loop) :
    t * relief / (1 + t * loop) * (1 + t * loop) = t * relief := by
  have := Rat.mul_nonneg h d
  exact Rat.div_mul_cancel (by grind)

/-- Intersecting all limits is a one-dimensional feasibility problem. -/
theorem row_threshold (peak limit gain relief loop t : Rat)
    (pos : 0 < 1 + t * loop) :
    peak - (gain * t * relief) / (1 + t * loop) ≤ limit ↔
    peak - limit ≤ t * (gain * relief - (peak - limit) * loop) := by
  have h : peak - (gain * t * relief) / (1 + t * loop) ≤ limit ↔
      peak - limit ≤ (gain * t * relief) / (1 + t * loop) := by grind
  rw [h, ← Rat.not_lt, Rat.div_lt_iff pos]
  have e : (peak - limit) * (1 + t * loop) - gain * t * relief =
      peak - limit - t * (gain * relief - (peak - limit) * loop) := by grind
  grind

theorem impossible (excess slope t : Rat) (a : 0 ≤ t) (b : t ≤ 1)
    (pos : 0 < excess) (bad : slope < excess) :
    ¬excess ≤ t * slope := by
  have small := Rat.mul_le_mul_of_nonneg_right b (by grind : 0 ≤ excess)
  by_cases q : t = 0
  · subst t
    grind
  · have strong := Rat.mul_lt_mul_of_pos_left bad (by grind : 0 < t)
    grind

theorem simultaneous (threshold : I → Rat) (i : I)
    (limiting : ∀ j, threshold j ≤ threshold i) (t : Rat) :
    (∀ j, threshold j ≤ t) ↔ threshold i ≤ t := by
  exact ⟨fun h => h i, fun h j => Rat.le_trans (limiting j) h⟩

theorem returned (drain back response : Rat) (d : drain ≠ 0)
    (balance : (drain - back) * response = 1) :
    (1 - back / drain) * (drain * response) = 1 := by
  have cancel := Rat.div_mul_cancel (a := back) d
  have step : (1 - back / drain) * drain = drain - back := by grind
  rw [← Rat.mul_assoc, step, balance]

theorem recurrence (α β amplitude gap : Rat)
    (p : 0 ≤ amplitude) (h : α < β) (w : β * amplitude < gap) :
    α * amplitude < gap := by
  have := Rat.mul_le_mul_of_nonneg_right (by grind : α ≤ β) p
  grind

end Propagation
