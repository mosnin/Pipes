import Std

/-!
# Progress with partial information

Fix an infinite execution of a concrete machine and the observation
sequence induced by a checked controller. Terminal goals can be padded
by repetition. A clear means no current execution owes this round.
The debt of the particular execution can clear earlier. It need not
reach its checkpoint at the same instant as any other execution.

These lemmas apply to any stream satisfying the update and rank
conditions. They do not verify TypeScript, the sensor wiring or time.
-/

namespace Fabric1.Watch

def Often (p : Nat → Prop) : Prop := ∀ n, ∃ i, n < i ∧ p i

theorem bounded_visit (p : Nat → Prop) (r : Nat → Nat)
    (descend : ∀ i, ¬ p i → r (i+1) < r i)
    (n : Nat) : ∃ i, n ≤ i ∧ i ≤ n + r n ∧ p i := by
  suffices aux : ∀ k m, r m ≤ k → ∃ i, m ≤ i ∧ i ≤ m + r m ∧ p i from
    aux (r n) n (Nat.le_refl _)
  intro k
  induction k with
  | zero =>
    intro m h
    by_cases hit : p m
    · exact ⟨m, by omega, by omega, hit⟩
    · have := descend m hit
      omega
  | succ k ih =>
    intro m h
    by_cases hit : p m
    · exact ⟨m, by omega, by omega, hit⟩
    · have drop := descend m hit
      obtain ⟨i,lo,hi,ok⟩ := ih (m+1) (by omega)
      exact ⟨i, by omega, by omega, ok⟩

theorem between_clears (goal clear debt : Nat → Prop)
    (advance : ∀ i, clear i ∨ debt i → ¬ goal (i+1) → debt (i+1))
    (consistent : ∀ i, debt i → ¬ clear i)
    (a b : Nat) (start : clear a) (stop : clear b) (lt : a < b) :
    ∃ i, a < i ∧ i ≤ b ∧ goal i := by
  by_cases hit : ∃ i, a < i ∧ i ≤ b ∧ goal i
  · exact hit
  exfalso
  have stays : ∀ j, a < j → j ≤ b → debt j := by
    intro j
    induction j with
    | zero => omega
    | succ j ih =>
      intro h low
      apply advance j
      · by_cases eq : j = a
        · exact Or.inl (eq.symm ▸ start)
        · exact Or.inr (ih (by omega) (by omega))
      · exact fun yes => hit ⟨j+1,h,low,yes⟩
  exact consistent b (stays b lt (Nat.le_refl _)) stop

structure Run where
  goal : Nat → Prop
  clear : Nat → Prop
  debt : Nat → Prop
  rank : Nat → Nat
  descend : ∀ i, ¬ clear i → rank (i+1) < rank i
  advance : ∀ i, clear i ∨ debt i → ¬ goal (i+1) → debt (i+1)
  consistent : ∀ i, debt i → ¬ clear i

theorem concrete_bound (x : Run) (R : Nat) (bound : ∀ i, x.rank i ≤ R)
    (n : Nat) : ∃ i, n < i ∧ i ≤ n + 2*R + 1 ∧ x.goal i := by
  obtain ⟨a,l,h,start⟩ := bounded_visit x.clear x.rank x.descend n
  obtain ⟨b,l',h',stop⟩ := bounded_visit x.clear x.rank x.descend (a+1)
  obtain ⟨i,lo,hi,g⟩ := between_clears x.goal x.clear x.debt x.advance x.consistent
    a b start stop (by omega)
  have := bound n
  have := bound (a+1)
  exact ⟨i, by omega, by omega, g⟩

theorem recurrent (x : Run) : Often x.goal := by
  intro n
  obtain ⟨a,l,_,start⟩ := bounded_visit x.clear x.rank x.descend n
  obtain ⟨b,l',_,stop⟩ := bounded_visit x.clear x.rank x.descend (a+1)
  obtain ⟨i,h,_,g⟩ := between_clears x.goal x.clear x.debt x.advance x.consistent
    a b start stop (by omega)
  exact ⟨i, by omega, g⟩

-- A stream following the refuting replies in a negative partition
-- cannot clear infinitely often. Finite losses are direct faults.
theorem losing_stream (clear : Nat → Prop) (loss : Nat → Nat)
    (weak : ∀ i, loss (i+1) ≤ loss i)
    (strict : ∀ i, clear i → loss (i+1) < loss i) : ¬ Often clear := by
  intro often
  have mono : ∀ i j, i ≤ j → loss j ≤ loss i := by
    intro i j h
    induction h with
    | refl => exact Nat.le_refl _
    | step _ ih => exact Nat.le_trans (weak _) ih
  have smaller : ∀ k i, loss i ≤ k → False := by
    intro k
    induction k with
    | zero =>
      intro i h
      obtain ⟨j,g,c⟩ := often i
      have l := mono i j (by omega)
      have d := strict j c
      omega
    | succ k ih =>
      intro i h
      obtain ⟨j,g,c⟩ := often i
      have l := mono i j (by omega)
      have d := strict j c
      exact ih (j+1) (by omega)
  exact smaller (loss 0) 0 (Nat.le_refl _)

end Fabric1.Watch
