import Std

/-!
Finite schedule indexing. Each suffix digit chooses one stream, starting
with the least significant digit. These theorems cover the enumeration,
independently of command translation or the continuous simulation.
-/
namespace Fabric1.Orders

def word (b : Nat) : Nat → Nat → List Nat
  | 0, _ => []
  | k+1, n => n % b :: word b k (n / b)

def rank (b : Nat) : List Nat → Nat
  | [] => 0
  | i :: tail => i + b * rank b tail

def valid (b : Nat) (v : List Nat) := ∀ i ∈ v, i < b

variable {b k n : Nat}

theorem length_word (b k n : Nat) : (word b k n).length = k := by
  induction k generalizing n with
  | zero => rfl
  | succ k ih => simp [word, ih]

theorem valid_word (pos : 0 < b) (k n : Nat) : valid b (word b k n) := by
  induction k generalizing n with
  | zero => simp [valid, word]
  | succ k ih =>
    intro j hj
    rw [word, List.mem_cons] at hj
    rcases hj with rfl | ht
    · exact Nat.mod_lt n pos
    · exact ih (n/b) j ht

/-- Enumeration has no duplicates within the requested range. -/
theorem rank_word (pos : 0 < b) (bound : n < b^k) : rank b (word b k n) = n := by
  induction k generalizing n with
  | zero => simp at bound; simp [word, rank, bound]
  | succ k ih =>
    rw [Nat.pow_succ] at bound
    rw [word, rank, ih ((Nat.div_lt_iff_lt_mul pos).mpr bound), Nat.mod_add_div]

theorem rank_bound {v : List Nat} (hv : valid b v) : rank b v < b^v.length := by
  induction v with
  | nil => simp [rank]
  | cons i t ih =>
    have h := hv i (by simp)
    have ht : valid b t := fun j hj => hv j (List.mem_cons.mpr (.inr hj))
    have le := Nat.mul_le_mul_left b (show rank b t + 1 ≤ b^t.length from ih ht)
    rw [Nat.mul_add, Nat.mul_one] at le
    rw [rank, List.length_cons, Nat.pow_succ']
    omega

/-- Every valid stream sequence is reached at its rank. -/
theorem word_rank {v : List Nat} (pos : 0 < b) (hv : valid b v) :
    word b v.length (rank b v) = v := by
  induction v with
  | nil => rfl
  | cons i t ih =>
    have h := hv i (by simp)
    have ht : valid b t := fun j hj => hv j (List.mem_cons.mpr (.inr hj))
    rw [List.length_cons, rank, word, Nat.add_mul_div_left _ _ pos,
      Nat.add_mul_mod_self_left, Nat.mod_eq_of_lt h, Nat.div_eq_of_lt h, Nat.zero_add, ih ht]

theorem rank_append (b : Nat) (p t : List Nat) :
    rank b (p ++ t) = rank b p + b^p.length * rank b t := by
  induction p with
  | nil => simp [rank]
  | cons i p ih =>
    rw [List.cons_append, rank, rank, List.length_cons, ih, Nat.mul_add, Nat.pow_succ',
      Nat.mul_assoc, Nat.add_assoc]

/-- Map a partition's local index to its unique full-family index. -/
theorem partition {p : List Nat} (pos : 0 < b) (hp : valid b p) (bound : n < b^k) :
    let full := rank b p + b^p.length * n
    full < b^(p.length+k) ∧ word b (p.length+k) full = p ++ word b k n := by
  have h : valid b (p ++ word b k n) :=
    List.forall_mem_append.mpr ⟨hp, valid_word pos k n⟩
  have small := rank_bound h
  have read := word_rank pos h
  rw [List.length_append, length_word, rank_append, rank_word pos bound] at small read
  exact ⟨small,read⟩

/-- Splitting by the next stream covers each valid suffix exactly once. -/
theorem unique_suffix {v : List Nat} (pos : 0 < b) (hv : valid b v) :
    ∃ j, (j < b^v.length ∧ word b v.length j = v) ∧
      (∀ i, (i < b^v.length ∧ word b v.length i = v) → i = j) := by
  refine ⟨rank b v, ⟨rank_bound hv, word_rank pos hv⟩, ?_⟩
  intro j hj
  exact (rank_word pos hj.1).symm.trans (congrArg (rank b) hj.2)

end Fabric1.Orders
