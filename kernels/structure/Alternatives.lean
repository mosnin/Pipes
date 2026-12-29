/-!
# Alternatives under partial observations

U represents valid combinations. For one predicate, yes means checked
and established. maybe means no evidence rules it out. For the entire
search the predicate is passing all requested tests. For a single
interaction it is failing that particular check. Every completion of
unknown results lies between the two bounds. We make no assumption on
the effect of retaining or removing another group.

These statements validate the abstract certificate rules. They do not
verify the code, the existence of a physical realization for every
completion, or the fidelity of a particular model.
-/

namespace Alternatives

variable {U : Type} {yes maybe actual : U → Prop}

def fits (yes maybe actual : U → Prop) : Prop :=
  (∀ i, yes i → actual i) ∧ (∀ i, actual i → maybe i)

theorem pessimistic (h : ∀ i, yes i → maybe i) : fits yes maybe yes :=
  ⟨fun _ a => a, h⟩

theorem optimistic (h : ∀ i, yes i → maybe i) : fits yes maybe maybe :=
  ⟨h, fun _ a => a⟩

/-- Among all completions of the observed table the optimistic and
pessimistic feasible cost bounds are both attainable. -/
theorem exact_range (cost : U → Nat) {lo hi : Nat}
    (h : ∀ i, yes i → maybe i) (hlo : ∃ i, maybe i ∧ cost i = lo)
    (hhi : ∃ i, yes i ∧ cost i = hi)
    (lower : ∀ i, maybe i → lo ≤ cost i) (upper : ∀ i, yes i → hi ≤ cost i) :
    (∀ a, fits yes maybe a →
      (∀ i, a i → lo ≤ cost i) ∧ (∃ i, a i ∧ cost i = hi)) ∧
    (∃ a, fits yes maybe a ∧ (∃ i, a i ∧ cost i = lo) ∧ ∀ i, a i → lo ≤ cost i) ∧
    (∃ a, fits yes maybe a ∧ (∃ i, a i ∧ cost i = hi) ∧ ∀ i, a i → hi ≤ cost i) := by
  refine ⟨?_, ⟨maybe, optimistic h, hlo, lower⟩, ⟨yes, pessimistic h, hhi, upper⟩⟩
  intro a ha
  obtain ⟨i, member, e⟩ := hhi
  exact ⟨fun j hj => lower j (ha.2 j hj), ⟨i, ha.1 i member, e⟩⟩

def least (r : U → U → Prop) (ok : U → Prop) (x : U) : Prop :=
  ok x ∧ ∀ i, r i x → ¬ok i

/-- Use cost comparison for optimality, strict inclusion of withdrawals
for minimal fixes, or strict inclusion of retained groups for failures. -/
theorem certificate (r : U → U → Prop) (x : U)
    (h : ∀ i, yes i → maybe i) :
    (∀ a, fits yes maybe a → least r a x) ↔
    (yes x ∧ ∀ j, r j x → ¬maybe j) := by
  constructor
  · intro all
    exact ⟨(all yes (pessimistic h)).1, (all maybe (optimistic h)).2⟩
  · intro pair a ha
    exact ⟨ha.1 x pair.1, fun j hj m => pair.2 j hj (ha.2 j m)⟩

theorem impossible (h : ∀ i, yes i → maybe i) :
    (∀ i, ¬maybe i) ↔ (∀ a, fits yes maybe a → ∀ i, ¬a i) :=
  ⟨fun no _ ha i ok => no i (ha.2 i ok), fun all => all maybe (optimistic h)⟩

theorem ties (cost : U → Nat) (k : Nat) (h : ∀ i, yes i → maybe i) :
    (∀ i, cost i = k → maybe i → yes i) ↔
    (∀ a, fits yes maybe a → ∀ i, cost i = k → (a i ↔ yes i)) :=
  ⟨fun proven _ ha i eq => ⟨fun p => proven i eq (ha.2 i p), ha.1 i⟩,
   fun all i eq => (all maybe (optimistic h) i eq).1⟩

theorem positive_cost (cost : U → Nat) (sub : U → U → Prop)
    (h : ∀ i j, sub i j → cost i < cost j) {x : U}
    (opt : least (fun i j => cost i < cost j) actual x) :
    least sub actual x :=
  ⟨opt.1, fun i f => opt.2 i (h i x f)⟩

/-- If one extra group clears a known failure, upward closure of
failure is false in every completion respecting both observations. -/
theorem compensation (extendsBy : U → U → Prop)
    {x y : U} (bad : yes x) (good : ¬maybe y) (plus : extendsBy x y)
    (ha : fits yes maybe actual) :
    ¬(∀ i j, extendsBy i j → actual i → actual j) :=
  fun monotone => good (ha.2 y (monotone x y plus (ha.1 x bad)))

end Alternatives
