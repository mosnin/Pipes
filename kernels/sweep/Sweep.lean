import Std

/-!
# Fabric1 coordinated design search

Ranks 1 through A split into k nonempty integer intervals. Rank 0 is
separate and may repeat. A draw below the denominator selects an interior
point even when the design space exceeds a machine word. These lemmas
cover the scheduling arithmetic, not the physical model or CPU time.
-/
namespace Fabric1.Sweep

def cut (A k i : Nat) := i * A / k
def width (A k i : Nat) := cut A k (i+1) - cut A k i

def rank (A k i draw denominator : Nat) :=
  1 + cut A k i + draw * width A k i / denominator

theorem monotone {A k i j : Nat} (h : i ≤ j) : cut A k i ≤ cut A k j :=
  Nat.div_le_div_right (Nat.mul_le_mul_right A h)

theorem step {A k : Nat} (hk : 0 < k) (h : k ≤ A) (i : Nat) :
    cut A k i + 1 ≤ cut A k (i+1) := by
  have b : i * A + k * 1 ≤ (i+1) * A := by rw [Nat.add_mul, Nat.one_mul, Nat.mul_one]; omega
  have c := Nat.div_le_div_right (c:=k) b
  rw [Nat.add_mul_div_left _ _ hk] at c
  exact c

theorem inside {A k i d D : Nat} (hk : 0 < k) (h : k ≤ A) (hd : d < D) :
    cut A k i < rank A k i d D ∧ rank A k i d D ≤ cut A k (i+1) := by
  have hi := step hk h i
  have w : width A k i > 0 := by unfold width; omega
  have hd' : D > 0 := by omega
  have u : d * width A k i / D < width A k i := by
    apply (Nat.div_lt_iff_lt_mul hd').mpr
    rw [Nat.mul_comm (width A k i) D]
    exact Nat.mul_lt_mul_of_pos_right hd w
  unfold rank
  generalize d * width A k i / D = offset at *
  unfold width at *
  omega

theorem ordered {A k i j x y D : Nat} (hk : 0 < k) (h : k ≤ A) (hij : i < j)
    (hx : x < D) (hy : y < D) : rank A k i x D < rank A k j y D := by
  exact Nat.lt_of_le_of_lt (Nat.le_trans (inside hk h hx).2 (monotone hij)) (inside hk h hy).1

theorem affordable {A k i d D : Nat} (hk : 0 < k) (h : k ≤ A)
    (hi : i < k) (hd : d < D) : 0 < rank A k i d D ∧ rank A k i d D ≤ A := by
  have bounds := inside (i:=i) hk h hd
  have endAt : cut A k k = A := Nat.mul_div_cancel_left _ hk
  have upper : cut A k (i+1) ≤ cut A k k := monotone hi
  omega

theorem exhaustive {A d D : Nat} (ha : 0 < A) (hd : d < D) (i : Nat) :
    rank A A i d D = i + 1 := by
  have trim (n : Nat) : cut A A n = n := by
    unfold cut
    rw [Nat.mul_comm, Nat.mul_div_cancel_left _ ha]
  have bounds := inside (i:=i) ha (Nat.le_refl A) hd
  rw [trim, trim] at bounds
  omega

theorem recover {b : Nat} (i : Nat) : b * (i / b) + i % b = i := Nat.div_add_mod _ _

theorem uniqueGroup {b p q i j : Nat} (hb : 0 < b) (hi : i < b) (hj : j < b)
    (h : b * p + i = b * q + j) : p = q ∧ i = j := by
  have f := congrArg (fun n => n / b) h
  change (b * p + i) / b = (b * q + j) / b at f
  rw [Nat.add_comm _ i, Nat.add_comm _ j, Nat.add_mul_div_left _ _ hb,
    Nat.add_mul_div_left _ _ hb, Nat.div_eq_of_lt hi, Nat.div_eq_of_lt hj] at f
  have eq : p = q := by omega
  rw [eq] at h
  exact ⟨eq, by omega⟩

end Fabric1.Sweep
