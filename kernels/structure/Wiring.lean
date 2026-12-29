import Std
/-!
# Closed findings about finite wiring

No assumptions about simulation, graph compilation, tests, or measurements.
A source outside 'share' can be used once among the selected targets. A block
of selected inputs with a small exclusive neighborhood has no assignment.
If every alternate edge must displace an owner below it in a strict order,
then locking the stated inputs forces the original legal assignment.
-/
namespace Wiring
variable {I O : Type} (allow : I → O → Prop) (share : O → Prop)

structure Legal (f : I → O) : Prop where
  allowed : ∀ i, allow i (f i)
  single : ∀ i j, f i = f j → ¬share (f i) → i = j

theorem shortage (inputs : List I) (outputs : List O)
    (distinct : inputs.Nodup)
    (locality : ∀ i ∈ inputs, ∀ j, allow i j → j ∈ outputs)
    (single : ∀ j ∈ outputs, ¬share j)
    (short : outputs.length < inputs.length) :
    ¬∃ f, Legal allow share f := by
  rintro ⟨f, h⟩
  have inc : inputs.map f ⊆ outputs := by
    intro j hj
    obtain ⟨i, hi, rfl⟩ := List.mem_map.mp hj
    exact locality i hi _ (h.allowed i)
  have unique : (inputs.map f).Nodup := by
    apply List.pairwise_map.mpr
    refine List.Pairwise.imp_of_mem ?_ distinct
    intro i k hi _ ne same
    exact ne (h.single i k same (single _ (locality i hi _ (h.allowed i))))
  have bound := unique.length_le_of_subset inc
  rw [List.length_map] at bound
  omega

/-- If an alternate assignment changes an input, its new source
must displace an unlocked owner with a smaller elimination rank. -/
theorem forced (f g : I → O) (fixed : I → Prop) (rank : I → Nat)
    (alternatives : ∀ i, ¬fixed i → ∀ out, allow i out → out ≠ f i →
      ∃ k, f k = out ∧ ¬share out ∧ (fixed k ∨ rank k < rank i))
    (legal : Legal allow share g)
    (locks : ∀ i, fixed i → g i = f i) : g = f := by
  have same : ∀ n i, rank i = n → g i = f i := by
    intro n
    induction n using Nat.strongRecOn with
    | ind n ih =>
      intro i hi
      by_cases match_i : g i = f i
      · exact match_i
      have open_i : ¬fixed i := fun hold => match_i (locks i hold)
      obtain ⟨k, source, once, smaller⟩ :=
        alternatives i open_i (g i) (legal.allowed i) match_i
      have old : g k = f k := by
        rcases smaller with hold | earlier
        · exact locks k hold
        · exact ih (rank k) (by omega) k rfl
      have eq := legal.single i k (old.trans source).symm once
      exact eq.symm ▸ old
  exact funext (fun i => same (rank i) i rfl)

/-- A family of locks rules out a rival exactly when it meets the
set of differing connections. No claim about untested performance. -/
theorem distinguishes (f g : I → O) (locks : I → Prop) :
    (¬∀ i, locks i → g i = f i) ↔ ∃ i, locks i ∧ g i ≠ f i := by
  classical
  simp

end Wiring
