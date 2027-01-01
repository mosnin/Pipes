import Std

/-!
The judge's predicate on a receipt is already evaluated. Each row is a
reviewed answer with a nonnegative charged cost. The prefix is held fixed.
We allow any completion consistent with the remaining number of rounds and
the funded cost cap. No probability model or worker independence is assumed.
-/
namespace Fabric1.Cutoff

structure Round where
  passes : Bool
  correct : Bool
  charge : Nat

def stops : List Round → Bool
  | [] => false
  | s :: rest => s.passes || stops rest

def credit : List Round → Nat
  | [] => 0
  | s :: rest => if s.passes then s.correct.toNat else credit rest

def spent : List Round → Nat
  | [] => 0
  | s :: rest => s.charge + if s.passes then 0 else spent rest

theorem binary (xs : List Round) : credit xs ≤ 1 := by
  induction xs with
  | nil => simp [credit]
  | cons x xs ih =>
    cases h : x.passes <;> cases g : x.correct <;> simp [credit, h, g, ih]

theorem earlier_exit (xs ys : List Round) (ok : stops xs = true) :
    credit (xs ++ ys) = credit xs ∧ spent (xs ++ ys) = spent xs := by
  induction xs with
  | nil => simp [stops] at ok
  | cons x xs ih =>
    cases h : x.passes with
    | true => simp [credit, spent, h]
    | false =>
      simp [stops, h] at ok
      obtain ⟨c, b⟩ := ih ok
      simp [credit, spent, h, c, b]

theorem later_exit (xs ys : List Round) (ok : stops xs = false) :
    credit (xs ++ ys) = credit ys ∧ spent (xs ++ ys) = spent xs + spent ys := by
  induction xs with
  | nil => simp [spent]
  | cons x xs ih =>
    simp [stops] at ok
    obtain ⟨c,b⟩ := ih ok.2
    simp [spent,credit,ok.1,c,b,Nat.add_assoc]

structure Band where
  lo : Nat
  value : Nat
  hi : Nat

def Band.Sound (b : Band) : Prop := b.lo ≤ b.value ∧ b.value ≤ b.hi

def grades (xs ys : List Round) (remaining : Nat) : Band :=
  ⟨credit xs, credit (xs ++ ys),
   if stops xs || remaining == 0 then credit xs else 1⟩

def costs (xs ys : List Round) (remaining cap : Nat) : Band :=
  ⟨spent xs, spent (xs ++ ys),
   if stops xs || remaining == 0 then spent xs else cap⟩

theorem grade_range (xs ys : List Round) (remaining : Nat) (size : ys.length = remaining) :
    (grades xs ys remaining).Sound := by
  cases h : stops xs with
  | true => simp [Band.Sound, grades, h, (earlier_exit xs ys h).1]
  | false =>
    have zero : credit xs = 0 := by simpa [credit] using (later_exit xs [] h).1
    by_cases done : remaining = 0
    · have e : ys = [] := List.length_eq_zero_iff.mp (size.trans done)
      simp [Band.Sound, grades, e, done]
    · simp [Band.Sound, grades, h, done, zero, binary (xs ++ ys)]

theorem cost_range (xs ys : List Round) (remaining cap : Nat)
    (size : ys.length = remaining) (funded : spent (xs ++ ys) ≤ cap) :
    (costs xs ys remaining cap).Sound := by
  cases h : stops xs with
  | true => simp [Band.Sound, costs, h, (earlier_exit xs ys h).2]
  | false =>
    by_cases done : remaining = 0
    · have e : ys = [] := List.length_eq_zero_iff.mp (size.trans done)
      simp [Band.Sound, costs, e, done]
    · have p := (later_exit xs ys h).2
      simp only [costs, Band.Sound, h, Bool.false_or, beq_iff_eq, ite_eq_right done]
      omega

/-- Without a restriction on the unseen grades, a single extra round
is enough to realize both possibilities, even at the same total cost. -/
theorem ambiguity (xs tail : List Round) (ok : stops xs = false) :
    ∃ a b : List Round, a.length = tail.length + 1 ∧ b.length = a.length ∧
      spent (xs ++ a) = spent (xs ++ b) ∧ credit (xs ++ a) = 0 ∧ credit (xs ++ b) = 1 := by
  refine ⟨⟨true,false,0⟩ :: tail, ⟨true,true,0⟩ :: tail, rfl, rfl, ?_⟩
  simp [fun ys => (later_exit xs ys ok).1, fun ys => (later_exit xs ys ok).2, credit, spent]

def every : List Band → Band
  | [] => ⟨1,1,1⟩
  | b :: rest => let t := every rest
                 ⟨min b.lo t.lo, min b.value t.value, min b.hi t.hi⟩

def totals : List Band → Band
  | [] => ⟨0,0,0⟩
  | b :: rest => let t := totals rest
                 ⟨b.lo + t.lo, b.value + t.value, b.hi + t.hi⟩

theorem every_repetition (rows : List Band) (ok : ∀ r ∈ rows, r.Sound) :
    (every rows).Sound := by
  induction rows with
  | nil => simp [every, Band.Sound]
  | cons r rs ih =>
    obtain ⟨a,b⟩ := List.forall_mem_cons.mp ok
    have c := ih b
    unfold Band.Sound at a c
    simp only [every,Band.Sound]
    omega

theorem aggregate (rows : List Band) (ok : ∀ r ∈ rows, r.Sound) :
    (totals rows).Sound := by
  induction rows with
  | nil => simp [totals, Band.Sound]
  | cons r rs ih =>
    obtain ⟨a,b⟩ := List.forall_mem_cons.mp ok
    have c := ih b
    unfold Band.Sound at a c
    simp only [totals,Band.Sound]
    omega

end Fabric1.Cutoff
