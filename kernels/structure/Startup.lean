import Std
/-!
# Startup decisions under interval observations

All measurements are integers in a common unit. A reading is a tuple.
Every point in a closed box is possible, including its boundary.
The list of layouts passing a case is an input to the theorem.
No assumption about the equations, continuous dynamics or physical plant.
-/

namespace Startup

structure Band where
  lo : Int
  hi : Int

variable {C S : Type} (box : C → S → Band) (ok : C → List Nat)

def Fits (i : C) (x : S → Int) : Prop :=
  ∀ k, (box i k).lo ≤ x k ∧ x k ≤ (box i k).hi

abbrev Meets (i j : C) : Prop :=
  ∀ k, (box i k).lo ≤ (box j k).hi ∧ (box j k).lo ≤ (box i k).hi

structure Valid (pick : C → Nat) : Prop where
  accepts : ∀ i, pick i ∈ ok i
  same : ∀ i j, Meets box i j → pick i = pick j

theorem unambiguous (pick : C → Nat) (h : Valid box ok pick)
    (i j : C) (x : S → Int) (left : Fits box i x) (right : Fits box j x) :
    pick i = pick j ∧ pick i ∈ ok j := by
  have equal := h.same i j fun k =>
    ⟨Int.le_trans (left k).1 (right k).2, Int.le_trans (right k).1 (left k).2⟩
  exact ⟨equal, equal.symm ▸ h.accepts j⟩

theorem consistent (choose : (S → Int) → Nat) (pick : C → Nat)
    (sane : ∀ i k, (box i k).lo ≤ (box i k).hi)
    (allowed : ∀ i, pick i ∈ ok i)
    (fixed : ∀ i x, Fits box i x → choose x = pick i) :
    Valid box ok pick := by
  refine ⟨allowed, ?_⟩
  intro i j cross
  let x := fun k => max (box i k).lo (box j k).lo
  have left : Fits box i x := by
    intro k
    dsimp [x]
    have := sane i k
    have := (cross k).2
    omega
  have right : Fits box j x := by
    intro k
    dsimp [x]
    have := sane j k
    have := (cross k).1
    omega
  exact (fixed i x left).symm.trans (fixed j x right)

theorem impossible (i : C) (group : List C)
    (connected : ∀ f, Valid box ok f → ∀ j ∈ group, f j = f i)
    (conflict : ∀ r ∈ ok i, ¬∀ j ∈ group, r ∈ ok j) :
    ¬∃ f, Valid box ok f := by
  rintro ⟨f, h⟩
  apply conflict _ (h.accepts i)
  intro j hj
  rw [← connected f h j hj]
  exact h.accepts j

end Startup
