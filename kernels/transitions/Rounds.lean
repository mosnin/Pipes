import Std

/-!
A round can finish in any order. Tests on an intermediate configuration
depend on which settings have finished. They never depend on their order.
A score here is an integer after choosing units and a sign. The statements
make no claim about a continuous plant between configurations.
-/
namespace Fabric1.Transition

abbrev Group := Nat → Prop

def Inside (s : Group) (changes : List Nat) := ∀ i, s i → i ∈ changes

def Corners (valid : Group → Prop) (changes : List Nat) :=
  ∀ s, Inside s changes → valid s

def Prefixes (valid : Group → Prop) (changes : List Nat) :=
  ∀ a b : List Nat, (a ++ b).Perm changes → valid (fun i => i ∈ a)

/-- Every possible prior is one of the checked subsets. Conversely each
subset can be exposed by completing its members before all other jobs. -/
theorem all_interleavings (valid : Group → Prop) (changes : List Nat) :
    Prefixes valid changes ↔ Corners valid changes := by
  constructor
  · intro h s hs
    classical
    let p := fun i => decide (s i)
    have hit := h _ _ (List.filter_append_perm p changes)
    have equal : (fun i => i ∈ changes.filter p) = s := by
      funext i
      apply propext
      simp only [List.mem_filter, p, decide_eq_true_eq]
      exact ⟨fun h => h.2, fun h => ⟨hs i h, h⟩⟩
    rw [equal] at hit
    exact hit
  · intro h a b perm
    apply h
    intro i hi
    exact perm.mem_iff.mp (List.mem_append_left b hi)

/-- Stopping at a failed subset is sound, including for larger batches. -/
theorem prune (valid : Group → Prop) (small big : List Nat)
    (sub : ∀ i, i ∈ small → i ∈ big) (bad : ¬ Prefixes valid small) :
    ¬ Prefixes valid big := by
  intro ok
  apply bad
  apply (all_interleavings valid small).mpr
  intro s hs
  apply (all_interleavings valid big).mp ok
  exact fun i h => sub i (hs i h)

/-- Pair checks alone can miss a three-way conflict. -/
theorem pairs_do_not_suffice :
    ∃ ok : Group → Prop, Prefixes ok [0,1] ∧ Prefixes ok [0,2] ∧
      Prefixes ok [1,2] ∧ ¬ Prefixes ok [0,1,2] := by
  refine ⟨fun s => ¬ (s 0 ∧ s 1 ∧ s 2), ?_, ?_, ?_, ?_⟩
  · refine (all_interleavings (fun s => ¬ (s 0 ∧ s 1 ∧ s 2)) [0,1]).mpr ?_
    intro s hs h
    have := hs 2 h.2.2
    simp at this
  · refine (all_interleavings (fun s => ¬ (s 0 ∧ s 1 ∧ s 2)) [0,2]).mpr ?_
    intro s hs h
    have := hs 1 h.2.1
    simp at this
  · refine (all_interleavings (fun s => ¬ (s 0 ∧ s 1 ∧ s 2)) [1,2]).mpr ?_
    intro s hs h
    have := hs 0 h.1
    simp at this
  · intro ok
    have bad := ok [0,1,2] [] (by simp)
    exact bad (by simp)

/-- At the same set of completed jobs and same number of rounds, a
stronger prior stays at least as strong under a common suffix. -/
theorem bottleneck (x y future : Int) (h : x ≤ y) :
    min x future ≤ min y future := by omega

def extend (prior : Int) : List Int → Int
  | [] => prior
  | v :: rest => extend (min prior v) rest

theorem every_suffix (future : List Int) (x y : Int) (h : x ≤ y) :
    extend x future ≤ extend y future := by
  induction future generalizing x y with
  | nil => exact h
  | cons v vs ih =>
    rw [extend, extend]
    exact ih _ _ (bottleneck x y v h)

/-- Counts must be accumulated independently of the best score. -/
theorem tied_later : ∃ x y z : Int, x < y ∧ min x z = min y z := by
  exact ⟨1,2,0,by decide⟩

theorem paced (bound : Int) (start : Int) (rest : List Int) :
    bound ≤ extend start rest ↔ bound ≤ start ∧ ∀ v ∈ rest, bound ≤ v := by
  induction rest generalizing start with
  | nil => simp [extend]
  | cons v vs ih =>
    rw [extend, ih]
    have split : bound ≤ min start v ↔ bound ≤ start ∧ bound ≤ v := by omega
    simp only [List.forall_mem_cons, split, and_assoc]

end Fabric1.Transition
