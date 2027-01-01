import Std

/-!
# Two questions about nested systems

A tally records population counts. A row records aggregate integer demands
and multiplicity after local checks. These values are inputs, not a theorem
about the source simulation. The budget proof quantifies over every integer
allocation from the original capacities through the stated ceiling.
-/

namespace Joint

structure Tally where
  total : Nat
  unknown : Nat
  failed : Nat
  eligible : Nat
  deriving DecidableEq

def Valid (a : Tally) := a.total = a.unknown + a.failed + a.eligible

instance (a : Tally) : Decidable (Valid a) := by unfold Valid; infer_instance

def combine (a b : Tally) : Tally :=
  ⟨a.total * b.total,
   a.unknown * b.total + (a.eligible + a.failed) * b.unknown,
   a.failed * (b.eligible + b.failed) + a.eligible * b.failed,
   a.eligible * b.eligible⟩

theorem conserve (a b : Tally) (ha : Valid a) (hb : Valid b) : Valid (combine a b) := by
  unfold Valid at *
  simp only [combine, ha, hb, Nat.add_mul, Nat.mul_add]
  omega

abbrev Caps (n : Nat) := Fin n → Nat
abbrev Row (n : Nat) := Caps n × Nat

variable {n : Nat}

def Below (a b : Caps n) : Prop := ∀ i, a i ≤ b i
instance (a b : Caps n) : Decidable (Below a b) := by unfold Below; infer_instance

def mass : List (Row n) → Nat
  | [] => 0
  | r :: rs => r.2 + mass rs

def score (p : Caps n) : List (Row n) → Nat
  | [] => 0
  | r :: rs => (if Below r.1 p then r.2 else 0) + score p rs

def held (p : Caps n) : List (Row n) → Nat
  | [] => 0
  | r :: rs => (if Below r.1 p then 0 else r.2) + held p rs

/-- Folding independent choices is valid for any deterministic vector rule.
    The rule carries simultaneous addition and exclusive maxima as special cases. -/
def pairs (op : Caps n → Caps n → Caps n) (a b : List (Row n)) : List (Row n) :=
  a.flatMap fun r => b.map fun s => (op r.1 s.1, r.2 * s.2)

theorem appendMass (a b : List (Row n)) : mass (a ++ b) = mass a + mass b := by
  induction a with
  | nil => simp [mass]
  | cons r a ih => simp [mass, ih, Nat.add_assoc]

theorem productMass (op : Caps n → Caps n → Caps n) (a b : List (Row n)) :
    mass (pairs op a b) = mass a * mass b := by
  have one (r : Row n) :
      mass (b.map fun s => (op r.1 s.1, r.2 * s.2)) = r.2 * mass b := by
    induction b with
    | nil => simp [mass]
    | cons s b ih => simp only [List.map_cons,mass,ih,Nat.mul_add]
  unfold pairs
  induction a with
  | nil => simp [mass]
  | cons r a ih => simp only [List.flatMap_cons,appendMass,one,ih,mass,Nat.add_mul]

/-- Merging equal signatures preserves coverage at every possible price point. -/
theorem coalesce (p r : Caps n) (s t : Nat) (rs : List (Row n)) :
    score p ((r,s) :: (r,t) :: rs) = score p ((r,s+t) :: rs) := by
  simp only [score]
  split <;> omega

theorem allocated (p : Caps n) (rows : List (Row n)) :
    score p rows + held p rows = mass rows := by
  induction rows with
  | nil => rfl
  | cons row rows ih =>
    simp only [mass, score, held]
    split <;> omega

theorem increasing (p q : Caps n) (rows : List (Row n)) (le : Below p q) :
    score p rows ≤ score q rows := by
  induction rows with
  | nil => exact Nat.le_refl _
  | cons r rows ih =>
    simp only [score]
    apply Nat.add_le_add _ ih
    by_cases h : Below r.1 p
    · have hq : Below r.1 q := fun i => Nat.le_trans (h i) (le i)
      simp [h,hq]
    · simp [h]

def bill (base price p : Caps n) : Nat :=
  ((List.finRange n).map (fun i => (p i - base i) * price i)).sum

theorem higher (base price p q : Caps n) (le : Below p q) :
    bill base price p ≤ bill base price q := by
  unfold bill
  generalize List.finRange n = indices
  induction indices with
  | nil => exact Nat.le_refl _
  | cons i is ih =>
    simp only [List.map_cons, List.sum_cons]
    exact Nat.add_le_add (Nat.mul_le_mul_right _ (Nat.sub_le_sub_right (le i) _)) ih

def edit (p : Caps n) (i : Fin n) (k : Nat) : Caps n :=
  fun j => if j = i then k else p j

inductive Cut (n : Nat) where
  | leaf
  | split (axis : Fin n) (k : Nat) (left right : Cut n)

variable (rows : List (Row n)) (base price : Caps n) (budget target paid : Nat)

/-- A box is unaffordable, cannot attain the target, or cannot improve
    on the incumbent even when cost is used as a tie breaker. -/
def audit (lo hi : Caps n) : Cut n → Bool
  | .leaf =>
    decide (budget < bill base price lo) ||
    decide (score hi rows < target) ||
    (decide (score hi rows = target) && decide (paid ≤ bill base price lo))
  | .split i k left right =>
    audit lo (edit hi i k) left && audit (edit lo i (k+1)) hi right

theorem bounds (p : Caps n) (afford : bill base price p ≤ budget)
    (tree : Cut n) (lo hi : Caps n)
    (hl : Below lo p) (hr : Below p hi)
    (ok : audit rows base price budget target paid lo hi tree = true) :
    score p rows ≤ target ∧ (score p rows = target → paid ≤ bill base price p) := by
  induction tree generalizing lo hi with
  | leaf =>
    have floor := higher base price lo p hl
    have ceiling := increasing p hi rows hr
    simp only [audit, Bool.or_eq_true, Bool.and_eq_true, decide_eq_true_eq] at ok
    omega
  | split i k l r il ir =>
    simp only [audit, Bool.and_eq_true] at ok
    by_cases h : p i ≤ k
    · apply il lo (edit hi i k) hl _ ok.1
      intro j
      by_cases e : j = i
      · simpa [edit,e] using h
      · simpa [edit,e] using hr j
    · apply ir (edit lo i (k+1)) hi _ hr ok.2
      intro j
      by_cases e : j = i
      · simp [edit,e]
        omega
      · simpa [edit,e] using hl j

end Joint
