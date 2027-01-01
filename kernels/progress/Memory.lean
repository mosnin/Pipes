import Std

/-!
A new register observes one event. The observation does not change plant
behavior. Rank descent concerns a stretch with no checkpoint in a required
walk. Here the state of the plant includes all previously installed memory.
-/
namespace Fabric1.Memory

inductive Overflow
  | wrap
  | saturate

def advance (mode : Overflow) (size old : Nat) :=
  if old + 1 < size then old + 1 else
    match mode with
    | .wrap => 0
    | .saturate => old

theorem bounded {size old : Nat} (mode : Overflow) (safe : old < size) :
    advance mode size old < size := by
  cases mode <;> simp only [advance] <;> split <;> omega

theorem wrapping {size : Nat} (positive : 0 < size) (n : Nat) :
    advance .wrap size (n % size) = (n+1) % size := by
  rw [← Nat.mod_add_mod n size 1]
  have h := Nat.mod_lt n positive
  unfold advance
  split
  · exact (Nat.mod_eq_of_lt (by omega)).symm
  · have eq : n % size + 1 = size := by omega
    rw [eq, Nat.mod_self]

theorem capped {size : Nat} (positive : 0 < size) (n : Nat) :
    advance .saturate size (min n (size-1)) = min (n+1) (size-1) := by
  simp only [advance]
  split <;> omega

variable {S E : Type} {step : S → E → S}

def pairStep (step : S → E → S) (fires : E → Bool) (mode : Overflow) (size : Nat)
    (p : S × Nat) (e : E) :=
  (step p.1 e, if fires e then advance mode size p.2 else p.2)

theorem projection (p : S × Nat) (e : E) (fires : E → Bool) (mode : Overflow) (size : Nat) :
    (pairStep step fires mode size p e).1 = step p.1 e := rfl

theorem frozen (p : S × Nat) (e : E) (fires : E → Bool) (mode : Overflow) (size : Nat)
    (other : fires e = false) :
    (pairStep step fires mode size p e).2 = p.2 := by
  simp [pairStep, other]

-- Remove the last image and close its gap in the remaining range.
theorem distinctValues {n size : Nat} (q : Nat → Nat)
    (inside : ∀ i, i < n → q i < size)
    (different : ∀ i j, i < j → j < n → q i ≠ q j) :
    n ≤ size := by
  induction n generalizing q size with
  | zero => omega
  | succ n ih =>
    let small := fun i => if q i < q n then q i else q i - 1
    have last := inside n (by omega)
    have bound : ∀ i, i < n → small i < size - 1 := by
      intro i hi
      have u := inside i (by omega)
      have v := different i n hi (by omega)
      dsimp only [small]
      split <;> omega
    have pair : ∀ i j, i < j → j < n → small i ≠ small j := by
      intro i j h k
      have a := different i n (by omega) (by omega)
      have b := different j n k (by omega)
      have d := different i j h (by omega)
      dsimp only [small]
      split <;> split <;> omega
    have := ih small bound pair
    omega

theorem strictDrop (rank : Nat → Nat) (i j : Nat) (before : i < j)
    (down : ∀ k, i ≤ k → k < j → rank (k+1) < rank k) :
    rank j < rank i := by
  induction j with
  | zero => omega
  | succ j ih =>
    have endStep := down j (by omega) (by omega)
    by_cases same : i = j
    · subst i
      exact endStep
    · have prev := ih (by omega) (fun k a b => down k a (by omega))
      omega

-- Each event on a certified, required, off-target stretch lowers rank.
-- At a repeated state only the added memory can account for this drop.
-- The result applies even when the extra memory is not a counter.
theorem lowerBound {visits slots : Nat} (state : Nat → S) (value : Nat → Nat)
    (time : Nat → Nat) (rank : S → Nat → Nat)
    (legal : ∀ k, value k < slots)
    (ordered : ∀ i j, i < j → j < visits → time i < time j)
    (same : ∀ i j, i < j → j < visits → state (time i) = state (time j))
    (forced : ∀ i j, i < j → j < visits → ∀ k, time i ≤ k → k < time j →
      rank (state (k+1)) (value (k+1)) < rank (state k) (value k)) :
    visits ≤ slots := by
  apply distinctValues (fun i => value (time i)) (fun i _ => legal _)
  intro i j h k sameValue
  have d := strictDrop (fun t => rank (state t) (value t)) (time i) (time j)
    (ordered i j h k) (forced i j h k)
  rw [same i j h k, sameValue] at d
  exact Nat.lt_irrefl _ d

end Fabric1.Memory
