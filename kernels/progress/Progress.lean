import Std

/-!
Soundness of Fabric1's two local certificates for recurrence games.

A run is indexed by event count. A permitted terminal stutters forever.
Unsafe states include unexpected stops. The result requires neither fair
selection among events nor a bound on time. The rank and layer constraints
are the obligations checked against the finite source graph. This file
proves implications of those obligations, not correctness of the TS parser.
-/
namespace Fabric1.Progress

variable {S : Type}

def Recurs (goal : S → Prop) (x : Nat → S) : Prop :=
  ∀ i, ∃ j, i ≤ j ∧ goal (x j)

def Play (next : S → S → Prop) (x : Nat → S) : Prop :=
  ∀ i, next (x i) (x (i+1))

structure Certificate (ok safe goal : S → Prop) (rank : S → Nat)
    (next : S → S → Prop) : Prop where
  safeHere : ∀ s, ok s → safe s
  stays : ∀ s t, ok s → next s t → ok t
  descends : ∀ s t, ok s → next s t → ¬goal s → rank t < rank s

variable {safe goal ok : S → Prop} {rank : S → Nat} {next : S → S → Prop}
variable {x : Nat → S}

theorem remains (c : Certificate ok safe goal rank next) (play : Play next x)
    (init : ok (x 0)) (i : Nat) : ok (x i) := by
  induction i with
  | zero => exact init
  | succ i ih => exact c.stays _ _ ih (play i)

theorem avoidsHazards (c : Certificate ok safe goal rank next) (play : Play next x)
    (init : ok (x 0)) : ∀ i, safe (x i) := by
  intro i
  exact c.safeHere _ (remains c play init i)

theorem withinRank (c : Certificate ok safe goal rank next) (play : Play next x)
    (init : ok (x 0)) (k : Nat) :
    ∀ i, rank (x i) ≤ k → ∃ j, i ≤ j ∧ j ≤ i + k ∧ goal (x j) := by
  induction k with
  | zero =>
    intro i bound
    by_cases h : goal (x i)
    · exact ⟨i, by omega, by omega, h⟩
    · have lt := c.descends _ _ (remains c play init i) (play i) h
      omega
  | succ k ih =>
    intro i bound
    by_cases h : goal (x i)
    · exact ⟨i, by omega, by omega, h⟩
    · have lt := c.descends _ _ (remains c play init i) (play i) h
      obtain ⟨j,lo,hi,g⟩ := ih (i+1) (by omega)
      exact ⟨j, by omega, by omega, g⟩

theorem recurring (c : Certificate ok safe goal rank next) (play : Play next x)
    (init : ok (x 0)) : Recurs goal x := by
  intro i
  obtain ⟨j,lo,_,g⟩ := withinRank c play init (rank (x i)) i (by omega)
  exact ⟨j,lo,g⟩

theorem nextVisit (c : Certificate ok safe goal rank next) (play : Play next x)
    (init : ok (x 0)) (i : Nat) :
    ∃ j, i < j ∧ j ≤ i + (1 + rank (x (i+1))) ∧ goal (x j) := by
  obtain ⟨j,lo,hi,g⟩ := withinRank c play init (rank (x (i+1))) (i+1) (by omega)
  exact ⟨j,by omega,by omega,g⟩

/- The supervisor must allow a nonempty set and preserve every external
   transition. A terminal off target has a stuttering successor. At a
   losing safe state either a compulsory event defeats the supervisor, or
   all available choices do. The argument also applies when the allowed
   set depends on additional controller memory folded into S. -/
variable {lose : S → Prop} {layer : S → Nat}

def Spoil (lose goal : S → Prop) (layer : S → Nat) (s t : S) : Prop :=
  lose t ∧ layer t ≤ layer s ∧ (goal s → layer t < layer s)

theorem compulsory {avail ext permit : S → S → Prop}
    (live : ∀ s, ∃ t, permit s t)
    (kept : ∀ s t, ext s t → permit s t)
    (valid : ∀ s t, permit s t → avail s t)
    (dual : ∀ s, lose s → safe s →
      (∃ t, ext s t ∧ Spoil lose goal layer s t) ∨
      (∀ t, avail s t → Spoil lose goal layer s t))
    (s : S) (ls : lose s) (ss : safe s) :
    ∃ t, permit s t ∧ Spoil lose goal layer s t := by
  rcases dual s ls ss with ⟨t, forced, defeats⟩ | allDefeat
  · exact ⟨t, kept _ _ forced, defeats⟩
  · obtain ⟨t,h⟩ := live s
    exact ⟨t,h,allDefeat t (valid _ _ h)⟩

theorem nonincrease (step : ∀ i, layer (x (i+1)) ≤ layer (x i))
    (i j : Nat) (le : i ≤ j) : layer (x j) ≤ layer (x i) := by
  induction le with
  | refl => exact Nat.le_refl _
  | step _ ih => exact Nat.le_trans (step _) ih

theorem noReturn (step : ∀ i, layer (x (i+1)) ≤ layer (x i))
    (fall : ∀ i, goal (x i) → layer (x (i+1)) < layer (x i)) :
    ¬ Recurs goal x := by
  intro forever
  have smaller : ∀ k, ∀ i, layer (x i) ≤ k → False := by
    intro k
    induction k with
    | zero =>
      intro i h
      obtain ⟨j,le,g⟩ := forever i
      have last := nonincrease step i j le
      have drop := fall j g
      omega
    | succ k ih =>
      intro i h
      obtain ⟨j,le,g⟩ := forever i
      have last := nonincrease step i j le
      have drop := fall j g
      exact ih (j+1) (by omega)
  exact smaller (layer (x 0)) 0 (Nat.le_refl _)

theorem counterplay (live : ∀ s, ∃ t, next s t)
    (block : ∀ s, lose s → safe s → ∃ t, next s t ∧ Spoil lose goal layer s t)
    (start : S) (lost : lose start) :
    ∃ y, y 0 = start ∧ Play next y ∧ ¬ ((∀ i, safe (y i)) ∧ Recurs goal y) := by
  classical
  have existsNext : ∀ s, ∃ t, next s t ∧ (lose s → safe s → Spoil lose goal layer s t) := by
    intro s
    by_cases h : lose s ∧ safe s
    · obtain ⟨t,good,adverse⟩ := block s h.1 h.2
      exact ⟨t,good,fun _ _ => adverse⟩
    · obtain ⟨t,good⟩ := live s
      exact ⟨t,good,fun ls ss => False.elim (h ⟨ls,ss⟩)⟩
  let f : S → S := fun s => Classical.choose (existsNext s)
  have spec (s : S) : next s (f s) ∧ (lose s → safe s → Spoil lose goal layer s (f s)) :=
    Classical.choose_spec (existsNext s)
  let y : Nat → S := Nat.rec start (fun _ s => f s)
  refine ⟨y,rfl,fun i => (spec (y i)).1,?_⟩
  rintro ⟨good,repeats⟩
  have outside (i : Nat) : lose (y i) := by
    induction i with
    | zero => exact lost
    | succ i ih => exact ((spec (y i)).2 ih (good i)).1
  have steps (i : Nat) : Spoil lose goal layer (y i) (y (i+1)) :=
    (spec (y i)).2 (outside i) (good i)
  exact noReturn (layer:=layer) (fun i => (steps i).2.1) (fun i => (steps i).2.2) repeats

end Fabric1.Progress
