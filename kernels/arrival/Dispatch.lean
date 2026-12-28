import Std

/-!
Two rounds. Choose a launch, observe its duration, choose another launch,
observe the last duration. An outcome can include an entire round of jobs.
The theorem statements do not assume that the simulated plant is correct.
-/
namespace Fabric1.Dispatch

variable {A B D E : Type}

abbrev Table (A D B E : Type) := A → D → B → E → Prop

def Fixed (ok : Table A D B E) := ∃ a b, ∀ d e, ok a d b e
def Responsive (ok : Table A D B E) := ∃ a, ∀ d, ∃ b, ∀ e, ok a d b e
def Hindsight (ok : Table A D B E) := ∀ d e, ∃ a b, ok a d b e

theorem fixed_responsive (ok : Table A D B E) :
    Fixed ok → Responsive ok := by
  rintro ⟨a, b, all⟩
  exact ⟨a, fun d => ⟨b, all d⟩⟩

theorem responsive_hindsight (ok : Table A D B E) :
    Responsive ok → Hindsight ok := by
  rintro ⟨a, resp⟩ d e
  obtain ⟨b, win⟩ := resp d
  exact ⟨a, b, win e⟩

/-- The second schedule can be compiled as a function of what was observed.
It never has the second duration as an input. -/
theorem decision_table (ok : Table A D B E) :
    Responsive ok ↔ ∃ a, ∃ f : D → B, ∀ d e, ok a d (f d) e := by
  constructor
  · rintro ⟨a, h⟩
    exact ⟨a, fun d => Classical.choose (h d), fun d => Classical.choose_spec (h d)⟩
  · rintro ⟨a, f, h⟩
    exact ⟨a, fun d => ⟨f d, h d⟩⟩

/-- When a policy cannot win, the environment can refute every choice
without depending on a future dispatch. -/
theorem counter_table (ok : Table A D B E) :
    ¬ Responsive ok ↔
    ∃ p : A → D, ∃ q : A → B → E, ∀ a b, ¬ ok a (p a) b (q a b) := by
  constructor
  · intro notWin
    have beat (a : A) : ∃ d, ∀ b, ∃ e, ¬ ok a d b e := by
      apply Classical.byContradiction
      intro no
      apply notWin
      refine ⟨a, ?_⟩
      intro d
      apply Classical.byContradiction
      intro none
      apply no
      refine ⟨d, ?_⟩
      intro b
      apply Classical.byContradiction
      intro safe
      apply none
      exact ⟨b, fun e => Classical.byContradiction (fun bad => safe ⟨e, bad⟩)⟩
    exact ⟨fun a => Classical.choose (beat a),
      fun a b => Classical.choose (Classical.choose_spec (beat a) b),
      fun a b => Classical.choose_spec (Classical.choose_spec (beat a) b)⟩
  · rintro ⟨p, q, refute⟩ ⟨a, win⟩
    obtain ⟨b, h⟩ := win (p a)
    exact refute a b (h (q a b))

theorem strict_response :
    ∃ ok : Table Unit Bool Bool Unit, Responsive ok ∧ ¬ Fixed ok := by
  refine ⟨fun _ d b _ => b = d, ⟨(), fun d => ⟨d, fun _ => rfl⟩⟩, ?_⟩
  rintro ⟨a, b, win⟩
  have := (win false ()).symm.trans (win true ())
  contradiction

theorem strict_hindsight :
    ∃ ok : Table Unit Unit Bool Bool, Hindsight ok ∧ ¬ Responsive ok := by
  refine ⟨fun _ _ b e => b = e, fun _ e => ⟨(), e, rfl⟩, ?_⟩
  rintro ⟨a, win⟩
  obtain ⟨b, all⟩ := win ()
  have := (all false).symm.trans (all true)
  contradiction

theorem monotone (ok maybe : Table A D B E)
    (sub : ∀ a d b e, ok a d b e → maybe a d b e) :
    Responsive ok → Responsive maybe := by
  rintro ⟨a, win⟩
  refine ⟨a, fun d => ?_⟩
  obtain ⟨b, h⟩ := win d
  exact ⟨b, fun e => sub a d b e (h e)⟩

/-- If an unmeasured outcome remains undecided, passing pessimistically
and failing optimistically are both sound decisions. -/
theorem partial_measurement (known actual possible : Table A D B E)
    (left : ∀ a d b e, known a d b e → actual a d b e)
    (right : ∀ a d b e, actual a d b e → possible a d b e) :
    (Responsive known → Responsive actual) ∧
    (¬ Responsive possible → ¬ Responsive actual) :=
  ⟨monotone known actual left, fun h v => h (monotone actual possible right v)⟩

/-- Optimizing every branch for its own finish time can give away margin
under the common deadline. -/
theorem local_tie_can_lose :
    ∃ t₁ t₂ t₃ x y z : Nat, t₁ < t₂ ∧ max t₁ t₃ = max t₂ t₃ ∧ min x z < min y z :=
  ⟨1,2,3,0,2,4,by decide⟩

end Fabric1.Dispatch
