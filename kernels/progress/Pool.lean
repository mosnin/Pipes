import Std

/-! Discrete, nonnegative slot demands. An independent family is a Cartesian
product of local choices. Per-slot maxima need not use a common trajectory.
These facts concern the mathematical model, not physical independence,
floating point integration, or the implementation of a particular solver. -/
namespace Fabric1.Pool

abbrev Trace := Nat → Nat
abbrev Family := Trace → Prop

def Exact (s : Family) (b : Trace) : Prop :=
  ∀ t, (∀ a, s a → a t ≤ b t) ∧ ∃ a, s a ∧ a t = b t

def Together (s q : Family) : Family :=
  fun r => ∃ a c, s a ∧ q c ∧ r = (fun t => a t + c t)

/-- Any family attains its own bound separately at each slot.
    Independence is needed for the converse direction, i.e. necessity. -/
theorem together_exact {s q : Family} {b d : Trace}
    (h : Exact s b) (k : Exact q d) :
    Exact (Together s q) (fun t => b t + d t) := by
  intro t
  constructor
  · rintro r ⟨a,c,ha,hc,rfl⟩
    exact Nat.add_le_add ((h t).1 a ha) ((k t).1 c hc)
  · obtain ⟨a,ha,ea⟩ := (h t).2
    obtain ⟨c,hc,ec⟩ := (k t).2
    exact ⟨_, ⟨a,c,ha,hc,rfl⟩, by simp [ea, ec]⟩

inductive Network where
  | cell (s : Family) (b : Trace) (holds : Exact s b)
  | pair (a c : Network)

def traces : Network → Family
  | .cell s _ _ => s
  | .pair a c => Together (traces a) (traces c)

def reserve : Network → Trace
  | .cell _ b _ => b
  | .pair a c => fun t => reserve a t + reserve c t

theorem network_exact (n : Network) : Exact (traces n) (reserve n) := by
  induction n with
  | cell _ _ holds => exact holds
  | pair _ _ left right => exact together_exact left right

theorem fits_iff (n : Network) (limit : Trace) :
    (∀ t, reserve n t ≤ limit t) ↔ (∀ a, traces n a → ∀ t, a t ≤ limit t) := by
  constructor
  · intro h a ha t
    exact Nat.le_trans ((network_exact n t).1 a ha) (h t)
  · intro h t
    obtain ⟨a,ha,e⟩ := (network_exact n t).2
    exact e ▸ h a ha t

/-- The amount can shrink as choices are reported, never rise above
    the reservation. A nonempty remaining family is essential. -/
theorem narrow {s q : Family} {b d : Trace} (h : Exact s b) (k : Exact q d)
    (sub : ∀ a, s a → q a) (t : Nat) : b t ≤ d t := by
  obtain ⟨a,ha,e⟩ := (h t).2
  exact e ▸ (k t).1 a (sub a ha)

/-- A label can be discarded if it uses no less resource on all
    unsettled slots, has no lower peak and ends no earlier, while
    retaining no more orders. Old slot vectors may then be forgotten. -/
structure Label where
  load : Trace
  finish : Nat
  count : Nat

def Fits (p : Label) (limit : Nat) := ∀ t, p.load t ≤ limit

def Covers (p q : Label) (first : Nat) : Prop :=
  p.finish ≤ q.finish ∧ q.count ≤ p.count ∧
  (∀ cap, Fits q cap → Fits p cap) ∧
  ∀ t, first ≤ t → p.load t ≤ q.load t

def join (p r : Label) : Label :=
  ⟨fun t => p.load t + r.load t, max p.finish r.finish, p.count * r.count⟩

theorem append_safe {p q r : Label} {first next : Nat} (h : Covers p q first)
    (future : ∀ t, t < first → r.load t = 0) (step : first ≤ next) :
    Covers (join p r) (join q r) next := by
  obtain ⟨done,choices,capacity,bound⟩ := h
  refine ⟨by simp only [join]; omega, Nat.mul_le_mul_right _ choices, ?_, ?_⟩
  · intro cap fit t
    by_cases old : t < first
    · have ignore : Fits q cap := fun i =>
        Nat.le_trans (Nat.le_add_right (q.load i) (r.load i)) (fit i)
      simpa [join, future t old] using capacity cap ignore t
    · exact Nat.le_trans (Nat.add_le_add_right (bound t (Nat.le_of_not_gt old)) _) (fit t)
  · intro t ht
    exact Nat.add_le_add_right (bound t (Nat.le_trans step ht)) _

end Fabric1.Pool
