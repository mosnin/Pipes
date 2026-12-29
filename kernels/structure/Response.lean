import Std

/-!
# Handoff depth in a response certificate

A paired vector records the two responses to one impulse. In a regime,
differentiating by that visit's duration multiplies by its paired rate.
A handoff copies the vector without a reset. The checker supplies columns
with actual derivations, and spans filtered by the number of handoffs.

This file proves closure, agreement and least distinguishing depth for
the algebraic relation. Analytic continuation to positive durations, the
conversion of physical equations into rates, arithmetic and the program
that constructs the certificate are separate obligations.
-/
namespace Response

variable {M V K : Type}

structure Model (M V K : Type) where
  initial : V
  origin : V
  rate : M → V → V
  edge : M → M → Prop
  blend : K → V → V → V
  equal : V → Prop
  linear : ∀ m k x y, rate m (blend k x y) = blend k (rate m x) (rate m y)
  emptyRate : ∀ m, rate m origin = origin
  equalZero : equal origin
  equalMix : ∀ k x y, equal x → equal y → equal (blend k x y)

variable (s : Model M V K)

/-- A concrete mixed derivative in the given regime, indexed by handoffs. -/
inductive Word : M → Nat → V → Prop where
  | seed (m) : Word m 0 s.initial
  | derive {m d x} : Word m d x → Word m d (s.rate m x)
  | move {m n d x} : Word m d x → s.edge m n → Word n (d+1) x

abbrev Columns (M V : Type) := M → Nat → V → Prop

variable (b : Columns M V)

/-- Span of the listed columns reachable through depth d. -/
inductive Span (m : M) (d : Nat) : V → Prop where
  | origin : Span m d s.origin
  | column {x e} : b m e x → e ≤ d → Span m d x
  | mix {x y} (k : K) : Span m d x → Span m d y → Span m d (s.blend k x y)

structure Checked : Prop where
  authentic : ∀ {m d x}, b m d x → Word s m d x
  start : ∀ m, Span s b m 0 s.initial
  rates : ∀ {m d x}, b m d x → Span s b m d (s.rate m x)
  exits : ∀ {m n d x}, b m d x → s.edge m n → Span s b n (d+1) x

variable {s b} {m n : M} {d e : Nat} {x : V}

theorem widen (le : d ≤ e) (p : Span s b m d x) : Span s b m e x := by
  induction p with
  | origin => exact .origin
  | column row depth => exact .column row (Nat.le_trans depth le)
  | mix k _ _ hx hy => exact .mix k hx hy

theorem invariant (c : Checked s b) (p : Span s b m d x) :
    Span s b m d (s.rate m x) := by
  induction p with
  | origin => rw [s.emptyRate]; exact .origin
  | column row depth => exact widen depth (c.rates row)
  | mix k _ _ hx hy => rw [s.linear]; exact .mix k hx hy

theorem carry (c : Checked s b) (link : s.edge m n) (p : Span s b m d x) :
    Span s b n (d+1) x := by
  induction p with
  | origin => exact .origin
  | column row depth => exact widen (Nat.succ_le_succ depth) (c.exits row link)
  | mix k _ _ hx hy => exact .mix k hx hy

theorem complete (c : Checked s b) (p : Word s m d x) : Span s b m d x := by
  induction p with
  | seed i => exact c.start i
  | derive _ ih => exact invariant c ih
  | move _ h ih => exact carry c h ih

theorem silent (p : Span s b m d x)
    (agree : ∀ {y h}, b m h y → h ≤ d → s.equal y) : s.equal x := by
  induction p with
  | origin => exact s.equalZero
  | column row depth => exact agree row depth
  | mix k _ _ hx hy => exact s.equalMix k _ _ hx hy

theorem through (c : Checked s b) (depth : Nat) :
    (∀ m e x, e ≤ depth → b m e x → s.equal x) ↔
    (∀ m e x, e ≤ depth → Word s m e x → s.equal x) := by
  constructor
  · intro agree i j y le word
    exact silent (widen le (complete c word)) (fun p h => agree i _ _ h p)
  · intro agree i j y le row
    exact agree i j y le (c.authentic row)

theorem all_histories (c : Checked s b) :
    (∀ m d x, b m d x → s.equal x) ↔
    (∀ m d x, Word s m d x → s.equal x) := by
  constructor
  · intro agree i j y word
    exact silent (complete c word) (fun p _ => agree i _ _ p)
  · intro agree i j y row
    exact agree i j y (c.authentic row)

theorem earliest (c : Checked s b) (row : b m d x) (gap : ¬s.equal x)
    (prior : ∀ i j y, j < d → b i j y → s.equal y) :
    (Word s m d x ∧ ¬s.equal x) ∧
    ∀ i j y, Word s i j y → ¬s.equal y → d ≤ j := by
  refine ⟨⟨c.authentic row, gap⟩, ?_⟩
  intro i j y word different
  apply Nat.le_of_not_gt
  intro earlier
  exact different (silent (complete c word)
    (fun p le => prior i _ _ (Nat.lt_of_le_of_lt le earlier) p))

end Response
