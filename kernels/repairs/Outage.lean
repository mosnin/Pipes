import Std

/-!
Outage budget decisions over exact rational weights. A curve maps a time
threshold to a joint mass. Each state has its own absolute error allowance.
A continuation may shift the threshold and mix the next observations.
Normalization, nonnegativity, coefficient agreement and the per-step
truncation bounds are premises. The results concern these finite laws.
The numerical generator, quadrature and floating point code need separate
validation.
-/
namespace Fabric1.Outage

def Near (x y radius : Rat) : Prop := x ≤ y + radius ∧ y ≤ x + radius

theorem same (x : Rat) : Near x x 0 := by
  unfold Near
  grind

theorem accumulate {x y z a b : Rat} (h : Near x y a) (k : Near y z b) :
    Near x z (a + b) := by
  unfold Near at *
  grind

theorem combine {x y u v a b : Rat} (h : Near x y a) (k : Near u v b) :
    Near (x + u) (y + v) (a + b) := by
  unfold Near at *
  grind

theorem scale {x y a r : Rat} (pos : 0 ≤ r) (h : Near x y a) :
    Near (r*x) (r*y) (r*a) := by
  constructor
  · rw [← Rat.mul_add]
    exact Rat.mul_le_mul_of_nonneg_left h.1 pos
  · rw [← Rat.mul_add]
    exact Rat.mul_le_mul_of_nonneg_left h.2 pos

variable {A S : Type}

structure Atom (A : Type) where
  point : A
  mass : Rat
  pos : 0 ≤ mass

def integrate (f : A → Rat) : List (Atom A) → Rat
  | [] => 0
  | a :: rest => a.mass * f a.point + integrate f rest

theorem integrated {f g r : A → Rat} (h : ∀ a, Near (f a) (g a) (r a))
    (xs : List (Atom A)) :
    Near (integrate f xs) (integrate g xs) (integrate r xs) := by
  induction xs with
  | nil => exact same 0
  | cons a xs ih => exact combine (scale a.pos (h a.point)) ih

theorem constant_mass (c : Rat) (xs : List (Atom A)) :
    integrate (fun _ => c) xs = integrate (fun _ => 1) xs * c := by
  induction xs with
  | nil => simp [integrate]
  | cons x xs ih =>
    simp only [integrate, ih, Rat.mul_one, Rat.add_mul]

structure Law (A : Type) where
  atoms : List (Atom A)
  unit : integrate (fun _ => 1) atoms = 1

def average (p : Law A) (f : A → Rat) := integrate f p.atoms

-- For example, common-degree coefficient pairs evaluated at any threshold.
theorem convex {f g : A → Rat} {e : Rat}
    (h : ∀ a, Near (f a) (g a) e) (p : Law A) :
    Near (average p f) (average p g) e := by
  have h' := integrated (r := fun _ => e) h p.atoms
  rw [constant_mass, p.unit, Rat.one_mul] at h'
  exact h'

def total (f : S → Rat) : List S → Rat
  | [] => 0
  | s :: ss => f s + total f ss

theorem add_states {f g e : S → Rat} (h : ∀ s, Near (f s) (g s) (e s))
    (states : List S) :
    Near (total f states) (total g states) (total e states) := by
  induction states with
  | nil => exact same 0
  | cons s ss ih => exact combine (h s) ih

-- Pick a future law of extra outage times for each state. This may
-- include many further inspections. For the same policy and state, its
-- law is independent of previous accumulated outage time.
def continuation (states : List S) (future : S → Law Rat)
    (tail : S → Rat → Rat) (t : Rat) : Rat :=
  total (fun s => average (future s) (fun elapsed => tail s (t - elapsed))) states

theorem tail_contraction {f g : S → Rat → Rat} {e : S → Rat}
    (h : ∀ s u, Near (f s u) (g s u) (e s))
    (states : List S) (future : S → Law Rat) (t : Rat) :
    Near (continuation states future f t) (continuation states future g t)
      (total e states) := by
  unfold continuation
  apply add_states
  intro s
  apply convex
  intro delta
  exact h s (t - delta)

-- The accumulated budget includes each substituted joint curve once.
inductive Chain : Rat → Rat → List Rat → Prop where
  | nil (x : Rat) : Chain x x []
  | step {x y z e : Rat} {rest : List Rat} :
    Near x y e → Chain y z rest → Chain x z (e :: rest)

theorem cumulative {x y : Rat} {es : List Rat} (h : Chain x y es) :
    Near x y (total id es) := by
  induction h with
  | nil x => exact same x
  | step first _ ih => exact accumulate first ih

-- Integrating a uniform tail error over the remaining time bounds both
-- mean and excess duration using any nonnegative integration rule.
theorem area {f g : A → Rat} {e : Rat}
    (h : ∀ a, Near (f a) (g a) e) (rule : List (Atom A)) :
    Near (integrate f rule) (integrate g rule) (integrate (fun _ => 1) rule * e) := by
  rw [← constant_mass]
  exact integrated (r := fun _ => e) h rule

-- Budget equality is acceptable. A strictly larger chance is necessary
-- to reject it. Ambiguous bands make no claim.
theorem accepted {p q e limit : Rat} (h : Near p q e)
    (upper : q + e ≤ limit) : p ≤ limit :=
  Rat.le_trans h.1 upper

theorem rejected {p q e limit : Rat} (h : Near p q e)
    (lower : limit < q - e) : limit < p := by
  unfold Near at h
  grind

theorem clipped_accept {p q e limit : Rat} (h : Near p q e)
    (valid : p ≤ 1) (upper : min 1 (q + e) ≤ limit) : p ≤ limit := by
  unfold Near at h
  grind

theorem clipped_reject {p q e limit : Rat} (h : Near p q e)
    (valid : 0 ≤ p) (lower : limit < max 0 (q - e)) : limit < p := by
  unfold Near at h
  grind

theorem no_overrun_at_horizon {p horizon budget : Rat}
    (support : horizon ≤ budget → p = 0) (full : horizon ≤ budget) : Near p 0 0 := by
  rw [support full]
  exact same 0

end Fabric1.Outage
