import Std

/-!
# Bounded time-varying rates

Exact rational lemmas for a row of integrated impulse coefficients,
a signed input staircase, and a tail with a known envelope. These
lemmas take the enclosures and linear response as hypotheses.
They cover neither the continuous ODE nor the numerical compiler.
-/
namespace LoadHistory

def magnitude (x : Rat) : Rat := if x < 0 then -x else x

def command (x r : Rat) : Rat := if x < 0 then -r else r

def integral (v : Nat → Rat) : Nat → Rat
  | 0 => 0
  | n+1 => integral v n + v n

theorem feasible (x r : Rat) (h : 0 ≤ r) :
    -r ≤ command x r ∧ command x r ≤ r := by
  unfold command
  split <;> grind

theorem realize (x r : Rat) : x * command x r = magnitude x * r := by
  unfold command magnitude
  split <;> grind

theorem support (x v r : Rat) (lo : -r ≤ v) (hi : v ≤ r) :
    x * v ≤ magnitude x * r := by
  unfold magnitude
  split
  next h =>
    have := Rat.mul_le_mul_of_nonneg_left lo (by grind : 0 ≤ -x)
    grind
  next h => exact Rat.mul_le_mul_of_nonneg_left hi (by grind)

theorem sum_le (x y : Nat → Rat) (h : ∀ k, x k ≤ y k) (n : Nat) :
    integral x n ≤ integral y n := by
  induction n with
  | zero => exact Rat.le_refl
  | succ n ih =>
    simp only [integral]
    have := h n
    grind

theorem optimal (a r v : Nat → Rat) (bounds : ∀ k, -r k ≤ v k ∧ v k ≤ r k) (n : Nat) :
    integral (fun k => a k * v k) n ≤
    integral (fun k => a k * command (a k) (r k)) n := by
  apply sum_le
  intro k
  rw [realize]
  exact support _ _ _ (bounds k).1 (bounds k).2

theorem constant_bound (a : Nat → Rat) (r c : Rat)
    (lo : -r ≤ c) (hi : c ≤ r) (n : Nat) :
    integral (fun k => a k * c) n ≤
    integral (fun k => a k * command (a k) r) n :=
  optimal a (fun _ => r) (fun _ => c) (fun _ => ⟨lo, hi⟩) n

/-- An input change is essential when a constant
input would stay under the budget for every end time. -/
theorem varying_required (response : (Nat → Rat) → Nat → Rat)
    (limit r : Rat) (inside : ∀ c, -r ≤ c → c ≤ r → ∀ k, response (fun _ => c) k ≤ limit)
    (v : Nat → Rat) (n : Nat) (allowed : ∀ k, -r ≤ v k ∧ v k ≤ r)
    (hit : limit < response v n) : ¬ ∀ k, v k = v 0 := by
  intro same
  have ev : v = fun _ => v 0 := funext same
  have no := inside (v 0) (allowed 0).1 (allowed 0).2 n
  rw [ev] at hit
  exact (Rat.not_lt.mpr no) hit

/-- Apply the endpoints on the two histories consecutively. -/
def advance (p x : Rat) (u : Rat) := p * x + u

theorem block_join (earlier later x u v : Rat) :
    advance later (advance earlier x u) v =
    advance (later * earlier) x (advance later u v) := by
  unfold advance
  grind

theorem signed_mean_lower (x lo hi : Rat) (l : lo ≤ x) (h : x ≤ hi) :
    (if 0 < lo then lo else if hi < 0 then -hi else 0) ≤ magnitude x := by
  unfold magnitude
  split <;> split <;> grind

theorem tube_cap (x top : Rat) (l : -top ≤ x) (h : x ≤ top) :
    magnitude x ≤ top := by
  unfold magnitude
  split <;> grind

theorem geometric (total block norm : Rat) (q : norm < 1)
    (remaining : total ≤ block + norm * total) :
    total ≤ block / (1-norm) := by
  rw [← Rat.not_lt, Rat.div_lt_iff (by grind : 0 < 1-norm)]
  grind

theorem tighten (step : Rat → Rat)
    (mono : ∀ x y, x ≤ y → step x ≤ step y)
    (peak cap : Rat) (tail : peak ≤ step peak) (safe : peak ≤ cap) :
    peak ≤ step cap := Rat.le_trans tail (mono _ _ safe)

theorem across_tail (known atEnd tail future : Rat) (h : future ≤ atEnd + tail)
    (u : Rat) (k : known ≤ u) (v : atEnd + tail ≤ u) :
    known ≤ u ∧ future ≤ u := ⟨k, Rat.le_trans h v⟩

end LoadHistory
