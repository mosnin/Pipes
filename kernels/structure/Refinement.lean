import Std

/-!
# Repeated design challenges

The grid has numbered points. There is no assumption that a proposed
design improves, or even that one exists. An exchange moves exactly one
previously unsolved point into the design. The reserved points stay
outside the exchange. The final test must include both sides of the
partition at both resolutions.

The last lemmas apply separately to a scalar response affine in its
input. They require a supplied interpolation identity and do not certify
the numerical solver or the model equations.
-/

namespace Fabric1.Refinement

structure Split where
  training : List Nat
  unseen : List Nat

def Covers (s : Split) (grid reserved : List Nat) : Prop :=
  (∀ i, i ∈ grid ↔ i ∈ s.training ∨ i ∈ s.unseen) ∧
  (∀ i ∈ s.training, i ∉ s.unseen) ∧
  (∀ i ∈ reserved, i ∉ grid)

def extend (s : Split) (i : Nat) : Split :=
  ⟨i :: s.training, s.unseen.filter (· != i)⟩

theorem conserve {s : Split} {grid reserved : List Nat} {i : Nat}
    (h : Covers s grid reserved) (fresh : i ∈ s.unseen) :
    Covers (extend s i) grid reserved := by
  rcases h with ⟨all, separate, beyond⟩
  refine ⟨?_, ?_, beyond⟩
  · intro j
    simp only [all, extend, List.mem_cons, List.mem_filter, bne_iff_ne]
    by_cases eq : j = i
    · subst j
      simp [fresh]
    · simp [eq]
  · intro j hj
    simp only [extend, List.mem_cons] at hj
    simp only [extend, List.mem_filter, bne_iff_ne]
    rcases hj with hji | prior
    · simp [hji]
    · simp [separate j prior]

-- Only the previous proposal is used to decide whether a point failed.
-- Accepting the point never asserts that it will pass on a later proposal.
inductive Exchanges : Split → Split → Nat → Prop where
  | done (s) : Exchanges s s 0
  | next {s t : Split} {i n : Nat} (fresh : i ∈ s.unseen)
      (later : Exchanges (extend s i) t n) : Exchanges s t (n + 1)

theorem partition {a b : Split} {grid reserved : List Nat} {n : Nat}
    (h : Covers a grid reserved) (steps : Exchanges a b n) :
    Covers b grid reserved := by
  induction steps with
  | done => exact h
  | next fresh _ ih => exact ih (conserve h fresh)

theorem noLeak {a b : Split} {grid reserved : List Nat} {n i : Nat}
    (h : Covers a grid reserved) (steps : Exchanges a b n) (hold : i ∈ reserved) :
    i ∉ b.training ∧ i ∉ b.unseen := by
  obtain ⟨all, _, outside⟩ := partition h steps
  have unavailable : ¬(i ∈ b.training ∨ i ∈ b.unseen) :=
    fun seen => outside i hold ((all i).mpr seen)
  exact ⟨fun used => unavailable (Or.inl used),fun seen => unavailable (Or.inr seen)⟩

theorem progress {s t : Split} {n : Nat} (steps : Exchanges s t n) :
    t.training.length = s.training.length + n ∧
      t.unseen.length + n ≤ s.unseen.length := by
  induction steps with
  | done => simp
  | @next s t i n fresh _ ih =>
    have smaller : (s.unseen.filter (· != i)).length < s.unseen.length := by
      apply List.length_filter_lt_length_iff_exists.mpr
      exact ⟨i, fresh, by simp⟩
    simp only [extend, List.length_cons] at ih
    omega

def clear (check : Nat → Bool → Prop) (ids : List Nat) : Prop :=
  ∀ i ∈ ids, check i false ∧ check i true

theorem replay {a b : Split} {grid reserved : List Nat} {n : Nat}
    (h : Covers a grid reserved) (steps : Exchanges a b n)
    (check : Nat → Bool → Prop)
    (trained : clear check b.training) (others : clear check b.unseen)
    (held : clear check reserved) :
    clear check (grid ++ reserved) := by
  intro i hi
  rcases List.mem_append.mp hi with here | there
  · rcases ((partition h steps).1 i).mp here with j | j
    · exact trained i j
    · exact others i j
  · exact held i there

-- One coarse original is shared by all screens and the final replay.
-- A screen still needs the current candidate for every point it checks.
theorem charge (original candidate fine screening limit : Nat)
    (h : original + candidate + 2 * fine + screening ≤ limit) :
    original + screening + candidate + fine + fine ≤ limit := by
  omega

theorem interior {a b w u v upper : Rat}
    (positive : 0 ≤ w) (other : 0 ≤ v) (complete : w + v = 1)
    (mix : u = w * a + v * b) (left : a ≤ upper) (right : b ≤ upper) :
    u ≤ upper := by
  have l := Rat.mul_le_mul_of_nonneg_left left positive
  have r := Rat.mul_le_mul_of_nonneg_left right other
  have scaled : w * upper + v * upper = upper := by
    rw [← Rat.add_mul, complete, Rat.one_mul]
  grind

theorem affineAtEveryTime (left right value limit : Nat → Rat) (w v : Rat)
    (hw : 0 ≤ w) (hv : 0 ≤ v) (sum : w + v = 1)
    (affine : ∀ t, value t = w * left t + v * right t)
    (a : ∀ t, left t ≤ limit t) (b : ∀ t, right t ≤ limit t) :
    ∀ t, value t ≤ limit t :=
  fun t => interior hw hv sum (affine t) (a t) (b t)

#print axioms partition
#print axioms noLeak
#print axioms progress
#print axioms replay
#print axioms charge
#print axioms affineAtEveryTime

end Fabric1.Refinement
