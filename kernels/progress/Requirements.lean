import Std

/-!
A state is the complete vector observed by the supervisor, including any
service memory. Time and the index in a demonstration are not part of it.
Local actions are labelled, even when two lead to the same successor.
These arguments concern the mathematical policy. The scenario reader,
finite-state compiler and arithmetic in simulators need separate tests.
-/
namespace Fabric1.Requirements

variable {A S : Type}

-- At a nonterminal state, allow at least one event. Every external and
-- every requested event is compulsory. No suppressed event may be chosen.
structure Admissible (enabled external keep cut chosen : A → Prop) : Prop where
  nonempty : ∃ a, chosen a
  available : ∀ a, chosen a → enabled a ∧ ¬cut a
  mandatory : ∀ a, external a ∨ keep a → chosen a

variable {enabled external keep cut chosen good : A → Prop}

def allGood (enabled cut good : A → Prop) (a : A) :=
  enabled a ∧ ¬cut a ∧ good a

theorem possible :
    (∃ policy, Admissible enabled external keep cut policy ∧ ∀ a, policy a → good a) ↔
    (∀ a, external a ∨ keep a → allGood enabled cut good a) ∧
      ∃ a, allGood enabled cut good a := by
  constructor
  · rintro ⟨policy, h, wins⟩
    have inside : ∀ a, policy a → allGood enabled cut good a := by
      intro a ha
      exact ⟨(h.available a ha).1, (h.available a ha).2, wins a ha⟩
    obtain ⟨a, ha⟩ := h.nonempty
    exact ⟨fun b b' => inside b (h.mandatory b b'), a, inside a ha⟩
  · rintro ⟨must, some⟩
    exact ⟨allGood enabled cut good, ⟨some, fun _ h => ⟨h.1, h.2.1⟩, must⟩,
      fun _ h => h.2.2⟩

theorem conflict (h : Admissible enabled external keep cut chosen) (a : A)
    (want : external a ∨ keep a) : ¬cut a :=
  (h.available a (h.mandatory a want)).2

theorem weaken {small fewer : A → Prop}
    (h : Admissible enabled external keep cut chosen)
    (hk : ∀ a, small a → keep a) (hc : ∀ a, fewer a → cut a) :
    Admissible enabled external small fewer chosen := by
  refine ⟨h.nonempty, ?_, ?_⟩
  · intro a ha
    exact ⟨(h.available a ha).1, fun v => (h.available a ha).2 (hc a v)⟩
  · intro a he
    exact h.mandatory a (he.imp_right (hk a))

-- A finite demonstration records each attempted event and whether it fired.
-- The same controlled system must implement every position on that walk.
abbrev Decision (S A : Type) := S → A → Bool

variable {step : S → A → S} {allow : Decision S A}
variable {attempt : Nat → A} {fired : Nat → Bool} {state : Nat → S}

def realizes (allow : Decision S A) (state : Nat → S)
    (attempt : Nat → A) (fired : Nat → Bool) (n : Nat) :=
  ∀ i, i < n → allow (state i) (attempt i) = fired i

def update (step : S → A → S) (s : S) (event : A) (fire : Bool) :=
  if fire then step s event else s

theorem consistent {n m i j : Nat} {other : Nat → S} {event : Nat → A}
    {taken : Nat → Bool}
    (p : realizes allow state attempt fired n) (q : realizes allow other event taken m)
    (a : i < n) (b : j < m) (same : state i = other j) (eq : attempt i = event j) :
    fired i = taken j := by
  rw [← p i a, ← q j b, same, eq]

def replay (step : S → A → S) (allow : Decision S A)
    (start : S) (attempt : Nat → A) : Nat → S
  | 0 => start
  | i+1 =>
    let s := replay step allow start attempt i
    update step s (attempt i) (allow s (attempt i))

theorem follows {n : Nat}
    (input : ∀ i, i < n → state (i+1) = update step (state i) (attempt i) (fired i))
    (matchesAll : realizes allow state attempt fired n) (j : Nat) (upto : j ≤ n) :
    replay step allow (state 0) attempt j = state j := by
  induction j with
  | zero => rfl
  | succ i ih =>
    have hi : i < n := by omega
    simp only [replay, ih (by omega), matchesAll i hi]
    exact (input i hi).symm

-- If every edge in a finite segment is required and its states avoid
-- the target, each step must strictly lower the certificate's rank.
theorem descent {rank : S → Nat} {start : Nat}
    (limit : Nat)
    (decreases : ∀ i, start ≤ i → i < start + limit → rank (state (i+1)) < rank (state i)) :
    rank (state (start+limit)) + limit ≤ rank (state start) := by
  induction limit with
  | zero => simp
  | succ m ih =>
    have previous := ih (fun i h l => decreases i h (by omega))
    have less := decreases (start+m) (by omega) (by omega)
    change rank (state (start + m + 1)) + (m + 1) ≤ rank (state start)
    omega

theorem noForcedLoop {rank : S → Nat} {goal : S → Prop} {first count : Nat}
    (requires : ∀ i, first ≤ i → i < first + count → allow (state i) (attempt i) = true)
    (advance : ∀ i, first ≤ i → i < first + count → state (i+1) = step (state i) (attempt i))
    (off : ∀ i, first ≤ i → i < first + count → ¬goal (state i))
    (less : ∀ s a, ¬goal s → allow s a = true → rank (step s a) < rank s)
    (nonempty : 0 < count) : state (first + count) ≠ state first := by
  intro same
  have down : ∀ i, first ≤ i → i < first + count →
      rank (state (i+1)) < rank (state i) := by
    intro i lo hi
    rw [advance i lo hi]
    exact less _ _ (off i lo hi) (requires i lo hi)
  have contradiction := descent count down
  rw [same] at contradiction
  omega

end Fabric1.Requirements
