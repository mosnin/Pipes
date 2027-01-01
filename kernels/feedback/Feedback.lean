import Std

/-!
Model one frozen sequence of scored answers. Missing or malformed readings
stop the review. The integer cutoff models the at-least rule. Costs are
nonnegative recorded charges for whole rounds. Claims concern these
semantics alone. Live workers can give different answers on a new run.
-/
namespace Fabric1.Feedback

structure Step where
  answer : Nat
  score : Option Int
  charge : Nat

def accepts (t : Int) (s : Step) : Prop :=
  ∃ v, s.score = some v ∧ t ≤ v

def revise (t : Int) (s : Step) : Prop :=
  ∃ v, s.score = some v ∧ v < t

def result (t : Int) : List Step → Option Nat
  | [] => none
  | s :: rest => match s.score with
    | none => none
    | some v => if t ≤ v then some s.answer else result t rest

def pay (t : Int) : List Step → Nat
  | [] => 0
  | s :: rest => s.charge + match s.score with
    | none => 0
    | some v => if t ≤ v then 0 else pay t rest

theorem first (t : Int) (xs : List Step) (a : Nat)
    (ok : result t xs = some a) :
    ∃ (prior : List Step) (s : Step) (tail : List Step),
    xs = prior ++ s :: tail ∧ (∀ x ∈ prior, revise t x) ∧
    accepts t s ∧ s.answer = a := by
  induction xs with
  | nil => simp [result] at ok
  | cons x xs ih =>
    cases hx : x.score with
    | none => simp [result, hx] at ok
    | some v =>
      by_cases hv : t ≤ v
      · simp [result, hx, hv] at ok
        exact ⟨[], x, xs, rfl, by simp, ⟨v, hx, hv⟩, ok⟩
      · simp [result, hx, hv] at ok
        obtain ⟨prior, s, tail, rfl, earlier, yes, eq⟩ := ih ok
        refine ⟨x :: prior, s, tail, rfl, ?_, yes, eq⟩
        exact List.forall_mem_cons.mpr ⟨⟨v, hx, by omega⟩, earlier⟩

theorem deliver (prior : List Step) (s : Step) (tail : List Step) (t : Int)
    (earlier : ∀ x ∈ prior, revise t x) (ok : accepts t s) :
    result t (prior ++ s :: tail) = some s.answer := by
  induction prior with
  | nil =>
    obtain ⟨v, h, hv⟩ := ok
    simp [result, h, hv]
  | cons x xs ih =>
    obtain ⟨⟨v, h, hv⟩, rest⟩ := List.forall_mem_cons.mp earlier
    simp [result, h, Int.not_le.mpr hv, ih rest]

theorem exhausted (xs : List Step) (t : Int) (no : ∀ s ∈ xs, ¬ accepts t s) :
    result t xs = none := by
  cases ok : result t xs with
  | none => rfl
  | some a =>
    obtain ⟨before, s, tail, rfl, _, yes, _⟩ := first t xs a ok
    exact False.elim (no s (by simp) yes)

theorem isolation (front extra : List Step) (t : Int) (a : Nat)
    (ok : result t front = some a) : result t (front ++ extra) = some a := by
  obtain ⟨prior, s, tail, rfl, earlier, yes, rfl⟩ := first t front a ok
  simpa using deliver prior s (tail ++ extra) t earlier yes

theorem invalid (s : Step) (tail : List Step) (t : Int) (bad : s.score = none) :
    result t (s :: tail) = none ∧ pay t (s :: tail) = s.charge := by
  simp [result, pay, bad]

theorem charged (prior : List Step) (s : Step) (tail : List Step) (t : Int)
    (earlier : ∀ x ∈ prior, revise t x) (ok : accepts t s) :
    pay t (prior ++ s :: tail) = (prior.map Step.charge).sum + s.charge := by
  induction prior with
  | nil =>
    obtain ⟨v,h,hv⟩ := ok
    simp [pay,h,hv]
  | cons x xs ih =>
    obtain ⟨⟨v,h,hv⟩, rest⟩ := List.forall_mem_cons.mp earlier
    simp [pay,h,Int.not_le.mpr hv,ih rest,Nat.add_assoc]

theorem cost_order (xs : List Step) (lo hi : Int) (relax : lo ≤ hi) :
    pay lo xs ≤ pay hi xs := by
  induction xs with
  | nil => simp [pay]
  | cons x xs ih =>
    cases h : x.score with
    | none => simp [pay, h]
    | some v =>
      simp only [pay, h]
      split <;> split <;> omega

/-- Lowering a cutoff cannot eliminate every exit on a trace that
already passed. It can still replace a correct answer with a wrong one. -/
theorem coverage (xs : List Step) (lo hi : Int) (relax : lo ≤ hi) (a : Nat)
    (ok : result hi xs = some a) : ∃ b, result lo xs = some b := by
  induction xs with
  | nil => simp [result] at ok
  | cons x xs ih =>
    cases h : x.score with
    | none => simp [result,h] at ok
    | some v =>
      by_cases hv : lo ≤ v
      · exact ⟨x.answer, by simp [result,h,hv]⟩
      · have hh : ¬hi ≤ v := by omega
        simp [result,h,hh] at ok
        simpa [result,h,hv] using ih ok

end Fabric1.Feedback
