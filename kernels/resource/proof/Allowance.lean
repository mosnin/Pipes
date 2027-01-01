import Std

/-!
# Uniform resource bounds for a family of installed subsystems

Use a different natural-valued charge for each selected installation.
The environment adds concurrent charges and takes a maximum for mutually
exclusive children. A parent's own demand stays outside the maximum.
These statements assume the projected tree and overlap rules are accurate.
-/
namespace Fabric1.Allowance

inductive Load where
  | fixed (amount : Nat)
  | copy (index : Nat)
  | both (left right : Load)
  | either (left right : Load)

def peak (f : Nat → Nat) : Load → Nat
  | .fixed n => n
  | .copy i => f i
  | .both a b => peak f a + peak f b
  | .either a b => max (peak f a) (peak f b)

def Covers (system : Load) (budget allowance : Nat) : Prop :=
  ∀ f : Nat → Nat, (∀ i, f i ≤ allowance) → peak f system ≤ budget

theorem monotone (system : Load) (f g : Nat → Nat) (h : ∀ i, f i ≤ g i) :
    peak f system ≤ peak g system := by
  induction system with
  | fixed _ => exact Nat.le_refl _
  | copy i => exact h i
  | both _ _ l r => exact Nat.add_le_add l r
  | either _ _ l r => simp only [peak]; omega

/-- The uniform assignment is itself permitted. It dominates every vector
    of independently chosen amounts up to the proposed allowance. -/
theorem uniform (system : Load) (budget allowance : Nat) :
    Covers system budget allowance ↔ peak (fun _ => allowance) system ≤ budget := by
  constructor
  · intro h
    exact h (fun _ => allowance) (fun _ => Nat.le_refl _)
  · intro h f bound
    exact Nat.le_trans (monotone system f (fun _ => allowance) bound) h

theorem cutoff (system : Load) (budget maximum : Nat)
    (ok : peak (fun _ => maximum) system ≤ budget)
    (over : budget < peak (fun _ => maximum + 1) system) (x : Nat) :
    Covers system budget x ↔ x ≤ maximum := by
  rw [uniform]
  constructor
  · intro passed
    by_cases h : maximum + 1 ≤ x
    · have above := monotone system (fun _ => maximum + 1) (fun _ => x) (fun _ => h)
      omega
    · omega
  · intro h
    exact Nat.le_trans (monotone system (fun _ => x) (fun _ => maximum) (fun _ => h)) ok

theorem blocked (system : Load) (budget : Nat)
    (over : budget < peak (fun _ => 0) system) (x : Nat) :
    ¬ Covers system budget x := by
  intro h
  exact Nat.not_le_of_lt over (h (fun _ => 0) (fun _ => Nat.zero_le x))

end Fabric1.Allowance
