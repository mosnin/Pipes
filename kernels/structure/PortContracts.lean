/-!
# Port contracts

Abstract soundness rules for the three domains and repeated refinement.
These statements concern relations and exact bounds. They do not verify
the TypeScript compiler, numeric conversions or physical realizability.
-/

namespace PortContracts

variable {X Y Z : Type}

/-- A relation includes every actual response on the admitted inputs. -/
def Covers (allowed : X → Prop) (f : X → Y) (R : X → Y → Prop) : Prop :=
  ∀ x, allowed x → R x (f x)

def Via (allowed : X → Prop) (R goal : X → Y → Prop) : Prop :=
  ∀ x y, allowed x → R x y → goal x y

variable {admit : X → Prop} {actual : X → Y} {R goal cut : X → Y → Prop}

theorem local_of_contract (h : Covers admit actual R) (p : Via admit R goal) :
    Covers admit actual goal :=
  fun x hx => p x _ hx (h x hx)

theorem installed_of_local {env : Z → Prop} {bind : Z → X}
    (input : ∀ z, env z → admit (bind z)) (h : Covers admit actual goal) :
    ∀ z, env z → goal (bind z) (actual (bind z)) :=
  fun z hz => h _ (input z hz)

theorem violation {x : X} (hx : admit x) (bad : ¬goal x (actual x))
    (h : Covers admit actual R) : ¬Via admit R goal :=
  fun p => bad (local_of_contract h p x hx)

/-- The downstream precondition must be justified by upstream premises
alone before its guarantee may be used. -/
theorem cascade {B : Y → Prop} {g : Y → Z} {S : Y → Z → Prop}
    {G : X → Z → Prop} (first : Covers admit actual R)
    (feeds : ∀ x y, admit x → R x y → B y)
    (second : Covers B g S)
    (outer : ∀ x y z, admit x → R x y → S y z → G x z) :
    Covers admit (fun x => g (actual x)) G := by
  intro x hx
  have h := first x hx
  exact outer x _ _ hx h (second _ (feeds x _ hx h))

theorem gap {x : X} {y : Y} (hx : admit x) (bad : ¬goal x y)
    (ok : Covers admit actual goal) : y ≠ actual x := by
  intro h
  exact bad (h.symm ▸ ok x hx)

theorem refine (old : Covers admit actual R) (rule : Covers admit actual cut) :
    Covers admit actual (fun x y => R x y ∧ cut x y) :=
  fun x hx => ⟨old x hx, rule x hx⟩

theorem all_copies {I : Type} (responses : I → X → Y)
    (old : ∀ i, Covers admit (responses i) R)
    (rule : ∀ i, Covers admit (responses i) cut) :
    ∀ i, Covers admit (responses i) (fun x y => R x y ∧ cut x y) :=
  fun i => refine (old i) (rule i)

theorem preserves (old : Via admit R goal) :
    Via admit (fun x y => R x y ∧ cut x y) goal :=
  fun x y hx h => old x y hx h.1

theorem strict {x : X} {y : Y} (possible : R x y) (excluded : ¬cut x y) :
    (fun a b => R a b ∧ cut a b) ≠ R := by
  intro h
  have hc : (fun a b => R a b ∧ cut a b) x y := by rw [h]; exact possible
  exact excluded hc.2

/-- A finite refinement history requires certification of every cut. -/
theorem history {cuts : List (X → Y → Prop)} (old : Covers admit actual R)
    (valid : ∀ c ∈ cuts, Covers admit actual c) :
    Covers admit actual (fun x y => R x y ∧ ∀ c ∈ cuts, c x y) :=
  fun x hx => ⟨old x hx, fun c hc => valid c hc x hx⟩

/-- Integer comparisons apply after positive common-denominator scaling. -/
theorem matching_bounds {feasible : X → Prop} {score : X → Int} {bound : Int}
    {witness : X} (hw : feasible witness) (hits : score witness = bound)
    (upper : ∀ x, feasible x → score x ≤ bound) (limit : Int) :
    (∀ x, feasible x → score x ≤ limit) ↔ bound ≤ limit := by
  constructor
  · intro h
    rw [← hits]
    exact h witness hw
  · exact fun h x hx => Int.le_trans (upper x hx) h

def deltas : Int → List Int → Int
  | _, [] => 0
  | start, x :: xs => (start - x) + deltas x xs

def finish : Int → List Int → Int
  | start, [] => start
  | _, x :: xs => finish x xs

/-- Signed substitutions telescope even when one term compensates another. -/
theorem telescope (start : Int) (chain : List Int) :
    deltas start chain = start - finish start chain := by
  induction chain generalizing start with
  | nil => simp [deltas, finish]
  | cons x xs ih =>
    simp only [deltas, finish, ih]
    omega

end PortContracts
