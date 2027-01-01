import Std

/-!
# Two bounds for the local design problem

The trial cost is the highest affine row at the trial, plus a quadratic
penalty. Use the same rows and penalty on both sides. All arithmetic in
these statements is exact. A box may have any number of fixed axes.
The weights may include the extra constant row used by the search.

This proves the interval for the local model given feasible witnesses.
It does not assert convergence of a solver, accuracy of the linearization,
roundoff control, or safety of the system.
-/

namespace Fabric1.Tuning

abbrev Point := Nat → Rat

def total (ids : List Nat) (f : Nat → Rat) : Rat :=
  match ids with
  | [] => 0
  | j :: rest => f j + total rest f

def mix (rows : List Nat) (w f : Nat → Rat) : Rat :=
  total rows (fun i => w i * f i)

theorem plus {p q r s : Rat} (a : p ≤ q) (b : r ≤ s) : p + r ≤ q + s := by
  grind

theorem each (ids : List Nat) (f g : Nat → Rat)
    (h : ∀ j ∈ ids, f j ≤ g j) : total ids f ≤ total ids g := by
  induction ids with
  | nil => exact Rat.le_refl
  | cons j js ih =>
    exact plus (h j (by simp)) (ih (fun k hk => h k (by simp [hk])))

theorem envelope (rows : List Nat) (w f : Nat → Rat) (t : Rat)
    (positive : ∀ i ∈ rows, 0 ≤ w i) (high : ∀ i ∈ rows, f i ≤ t) :
    mix rows w f ≤ total rows w * t := by
  induction rows with
  | nil => simp [mix, total, Rat.zero_mul]
  | cons i rest ih =>
    have step := Rat.mul_le_mul_of_nonneg_left (high i (by simp)) (positive i (by simp))
    have tail := ih (fun j hj => positive j (by simp [hj])) (fun j hj => high j (by simp [hj]))
    rw [total, Rat.add_mul]
    exact plus step tail

theorem squares (d : Rat) : 0 ≤ d * d := by
  rcases Rat.nonneg_total d with h | h
  · exact Rat.mul_nonneg h h
  · have h' := Rat.mul_nonneg h h
    rw [Rat.neg_mul, Rat.mul_neg, Rat.neg_neg] at h'
    exact h'

-- q = μ / 2. At a lower endpoint the derivative is nonnegative,
-- at the upper endpoint nonpositive. Otherwise it vanishes.
def optimal (q p l h u : Rat) : Prop :=
  (u = l ∧ 0 ≤ p + 2*q*u) ∨ (u = h ∧ p + 2*q*u ≤ 0) ∨ p + 2*q*u = 0

theorem coordinate (q p l h u v : Rat) (hq : 0 ≤ q)
    (k : optimal q p l h u) (lv : l ≤ v) (vh : v ≤ h) :
    p*u + q*u*u ≤ p*v + q*v*v := by
  have support : 0 ≤ (p + 2*q*u)*(v-u) := by
    rcases k with ⟨rfl,hp⟩ | ⟨rfl,hp⟩ | hp
    · exact Rat.mul_nonneg hp ((Rat.le_iff_sub_nonneg _ _).mp lv)
    · have a : 0 ≤ -(p + 2*q*u) := by grind
      have b : 0 ≤ -(v-u) := by grind
      have c := Rat.mul_nonneg a b
      rw [Rat.neg_mul, Rat.mul_neg, Rat.neg_neg] at c
      exact c
    · rw [hp, Rat.zero_mul]
      exact Rat.le_refl
  have extra := Rat.mul_nonneg hq (squares (v-u))
  grind

structure Row where
  offset : Rat
  normal : Point

def price (dims : List Nat) (r : Row) (v : Point) : Rat :=
  r.offset + total dims (fun j => r.normal j * v j)

def penalty (dims : List Nat) (q : Rat) (v : Point) : Rat :=
  total dims (fun j => q * v j * v j)

def slope (rows : List Nat) (r : Nat → Row) (w : Point) (j : Nat) : Rat :=
  mix rows w (fun i => (r i).normal j)

def combined (dims rows : List Nat) (r : Nat → Row) (w : Point) (q : Rat) (v : Point) : Rat :=
  mix rows w (fun i => (r i).offset) +
    total dims (fun j => slope rows r w j * v j + q * v j * v j)

theorem distribute (dims rows : List Nat) (r : Nat → Row) (w : Point) (j : Nat) (v : Point) :
    mix rows w (fun i => price (j :: dims) (r i) v) =
      slope rows r w j * v j + mix rows w (fun i => price dims (r i) v) := by
  induction rows with
  | nil => simp [slope, mix, total, Rat.zero_mul, Rat.zero_add]
  | cons i is ih =>
    simp only [slope, mix, total, price] at ih ⊢
    grind

theorem rewriteCost (dims rows : List Nat) (r : Nat → Row) (w : Point) (q : Rat) (v : Point) :
    combined dims rows r w q v =
      mix rows w (fun i => price dims (r i) v) + penalty dims q v := by
  induction dims with
  | nil => simp [combined, penalty, price, total, Rat.add_zero]
  | cons j js ih =>
    rw [distribute]
    simp only [combined, penalty, total] at ih ⊢
    grind

theorem lower (dims rows : List Nat) (r : Nat → Row) (w l h u v : Point) (q t : Rat)
    (hq : 0 ≤ q) (positive : ∀ i ∈ rows, 0 ≤ w i) (unit : total rows w = 1)
    (certificate : ∀ j ∈ dims, optimal q (slope rows r w j) (l j) (h j) (u j))
    (feasible : ∀ j ∈ dims, l j ≤ v j ∧ v j ≤ h j)
    (high : ∀ i ∈ rows, price dims (r i) v ≤ t) :
    combined dims rows r w q u ≤ t + penalty dims q v := by
  have comparison : combined dims rows r w q u ≤ combined dims rows r w q v := by
    apply plus Rat.le_refl
    apply each
    exact fun j hj => coordinate q _ _ _ _ _ hq (certificate j hj)
      (feasible j hj).1 (feasible j hj).2
  have bound := envelope rows w (fun i => price dims (r i) v) t positive high
  rw [unit, Rat.one_mul] at bound
  rw [rewriteCost dims rows r w q v] at comparison
  exact Rat.le_trans comparison (plus bound Rat.le_refl)

-- A feasible candidate that attains its largest row supplies the upper
-- witness. The result compares it with every feasible alternative.
theorem regret (lo trial rival eps : Rat) (bound : lo ≤ rival)
    (gap : trial - lo ≤ eps) : trial ≤ rival + eps := by
  grind

#print axioms envelope
#print axioms coordinate
#print axioms distribute
#print axioms rewriteCost
#print axioms lower
#print axioms regret

end Fabric1.Tuning
