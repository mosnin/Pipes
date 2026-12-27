import Std

/-!
The bounded until kernel compares finite ordered values. Any particular
trace with its two sentinels and its signed zeros embeds in the integers
by rank. The results below are about the exact ordered summary, not float
arithmetic or the host implementation.
-/
namespace Fabric1.Timing

structure Block where
  hold : Int
  finish : Int

def seq (x y : Block) : Block :=
  ⟨min x.hold y.hold, max x.finish (min x.hold y.finish)⟩

theorem seq_assoc (a b c : Block) : seq (seq a b) c = seq a (seq b c) := by
  simp only [seq, Block.mk.injEq]
  constructor <;> omega

def better (x y : Block) : Prop := x.hold ≤ y.hold ∧ x.finish ≤ y.finish

theorem seq_mono (a b c d : Block) (left : better a b) (right : better c d) :
    better (seq a c) (seq b d) := by
  unfold better at *
  simp only [seq]
  constructor <;> omega


/-- The right stack can be reduced before it is attached to the left one. -/
theorem fold_seq (xs : List Block) (a b : Block) :
    xs.foldl seq (seq a b) = seq a (xs.foldl seq b) := by
  induction xs generalizing a b with
  | nil => rfl
  | cons x xs ih =>
    simp only [List.foldl_cons, seq_assoc, ih]

theorem fifo (left right : List Block) (a b : Block) :
    (left ++ b :: right).foldl seq a = seq (left.foldl seq a) (right.foldl seq b) := by
  rw [List.foldl_append, List.foldl_cons, fold_seq]

-- No condition is imposed on a guard at the moment of discharge.
def witness (z : Int) (xs : List Block) : Prop :=
  ∃ earlier x suffix, xs = earlier ++ x :: suffix ∧
    (∀ v ∈ earlier, z ≤ v.hold) ∧ z ≤ x.finish

theorem head_witness (z : Int) (x : Block) (xs : List Block) :
    witness z (x :: xs) ↔ z ≤ x.finish ∨ (z ≤ x.hold ∧ witness z xs) := by
  constructor
  · rintro ⟨p, h, q, eq, beforeAll, meets⟩
    cases p with
    | nil =>
      simp only [List.nil_append, List.cons.injEq] at eq
      exact Or.inl (eq.left.symm ▸ meets)
    | cons y ys =>
      simp only [List.cons_append, List.cons.injEq] at eq
      obtain ⟨rfl, tail⟩ := eq
      exact Or.inr ⟨beforeAll x (by simp), ys, h, q, tail,
        fun v hv => beforeAll v (by simp [hv]), meets⟩
  · rintro (first | ⟨guarded,p,h,q,tail,allHold,meets⟩)
    · exact ⟨[], x, xs, rfl, by simp, first⟩
    · refine ⟨x :: p, h, q, by simp [tail], ?_, meets⟩
      intro v hv
      rcases List.mem_cons.mp hv with rfl | rest
      · exact guarded
      · exact allHold v rest

/-- The summary is exact for every finite threshold between the sentinels. -/
theorem satisfies (xs : List Block) (z top bottom : Int) (lo : bottom < z) :
    z ≤ (xs.foldr seq ⟨top, bottom⟩).finish ↔ witness z xs := by
  induction xs with
  | nil => simp [witness, show ¬z ≤ bottom by omega]
  | cons x xs ih =>
    rw [head_witness, List.foldr_cons, ← ih]
    simp only [seq]
    omega

theorem holds (xs : List Block) (z top bottom : Int) (hi : z ≤ top) :
    z ≤ (xs.foldr seq ⟨top, bottom⟩).hold ↔ ∀ v ∈ xs, z ≤ v.hold := by
  induction xs with
  | nil => simp [hi]
  | cons x xs ih =>
    rw [List.foldr_cons, List.forall_mem_cons, ← ih]
    simp only [seq]
    omega

/-- Waiting is compulsory, including on a positive lower time bound. -/
theorem delayed (wait eligible : List Block) (z top bottom : Int)
    (lo : bottom < z) (hi : z ≤ top) :
    z ≤ min (wait.foldr seq ⟨top, bottom⟩).hold
      (eligible.foldr seq ⟨top, bottom⟩).finish ↔
    (∀ v ∈ wait, z ≤ v.hold) ∧ witness z eligible := by
  rw [← holds wait z top bottom hi, ← satisfies eligible z top bottom lo]
  omega

end Fabric1.Timing
