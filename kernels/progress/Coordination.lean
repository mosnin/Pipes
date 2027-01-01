import Std

/-!
A bounded perfect-information decision tree. A terminal predicate may
include every earlier capacity and local policy check. A lane type
represents precisely the alternatives in the local language at this
history. For a fixed observation use a singleton. These theorems describe
the semantics of the game. They do not certify the TypeScript implementation,
a specific schedule's input data or any physical device.
-/
namespace Fabric1.Coordination

inductive Game where
  | stop (ok : Prop)
  | request (moves : Type) (next : moves → Game)
  | respond (moves : Type) (next : moves → Game)

/-- An outside request is universally quantified. Only the dispatcher
    can choose a continuation. -/
def wins : Game → Prop
  | .stop ok => ok
  | .request _ next => ∀ x, wins (next x)
  | .respond _ next => ∃ x, wins (next x)

/-- Tree of failed replies. Exhibit one outside branch or cover all
    controlled alternatives at each step. -/
def obstruction : Game → Prop
  | .stop ok => ¬ok
  | .request _ next => ∃ x, obstruction (next x)
  | .respond _ next => ∀ x, obstruction (next x)

theorem obstruction_iff (g : Game) : obstruction g ↔ ¬ wins g := by
  induction g with
  | stop ok => exact Iff.rfl
  | request moves next ih =>
    simp only [wins, obstruction, ih]
    exact ⟨fun ⟨x,h⟩ k => h (k x),
      fun h => Classical.byContradiction (fun no =>
        h (fun x => Classical.byContradiction (fun bad => no ⟨x, bad⟩)))⟩
  | respond moves next ih =>
    simp only [wins, obstruction, ih, not_exists]

/-- A full sequence can look feasible when inspected in hindsight. -/
def screened : Game → Prop
  | .stop ok => ok
  | .request _ next => ∃ x, screened (next x)
  | .respond _ next => ∃ x, screened (next x)

def total : Game → Prop
  | .stop _ => True
  | .request α next => Nonempty α ∧ ∀ a, total (next a)
  | .respond _ next => ∀ a, total (next a)

theorem winning_is_screened (g : Game) (h : total g) (safe : wins g) : screened g := by
  induction g with
  | stop ok => exact safe
  | request moves next ih =>
    change Nonempty moves ∧ _ at h
    obtain ⟨x⟩ := h.1
    exact ⟨x, ih x (h.2 x) (safe x)⟩
  | respond moves next ih =>
    obtain ⟨x, hx⟩ := safe
    exact ⟨x, ih x (h x) hx⟩

variable {I D : Type} (f : I → D → Game)

/-- An observed request and response pair under prior information.
    To admit d one must win with that same d for all possible i. -/
def prior (_observed : I) (d : D) := ∀ i, wins (f i d)

/-- Respond after the request. The strategy still has to cover all
    other requests, but may issue a different response to each. -/
def current (i : I) (d : D) :=
  (∀ j, ∃ e, wins (f j e)) ∧ wins (f i d)

theorem prior_in_current (i : I) (d : D) (h : prior f i d) : current f i d :=
  ⟨fun j => ⟨d, h j⟩, h i⟩

theorem prior_witness [Nonempty I] (d : D) :
    (∃ i, prior f i d) ↔ wins (.request I (fun j => f j d)) := by
  obtain ⟨j⟩ := ‹Nonempty I›
  exact ⟨fun ⟨_,h⟩ => h, fun h => ⟨j,h⟩⟩

theorem current_iff (i : I) :
    (∃ d, current f i d) ↔ wins (.request I (fun j => .respond D (f j))) := by
  constructor
  · rintro ⟨_,h,_⟩
    exact h
  · intro safe
    obtain ⟨d, hd⟩ := safe i
    exact ⟨d, safe, hd⟩

/-- Two requests in one wave need no decision in between. Their
    linearization may change without changing the winning predicate. -/
theorem requests_commute :
    wins (.request I (fun i => .request D (f i))) ↔
    wins (.request D (fun d => .request I (fun i => f i d))) :=
  ⟨fun h d i => h i d, fun h i d => h d i⟩

/-- Strict separation. Both complete streams are feasible but a
    dispatcher cannot predict a free future input. -/
def echo (i d : Bool) : Game := .stop (i = d)

theorem strict_gain (i : Bool) : current echo i i ∧ ¬ ∃ d, prior echo i d := by
  refine ⟨⟨fun j => ⟨j,rfl⟩,rfl⟩,?_⟩
  rintro ⟨d,h⟩
  have a : false = d := h false
  have b : true = d := h true
  exact Bool.false_ne_true (a.trans b.symm)

end Fabric1.Coordination