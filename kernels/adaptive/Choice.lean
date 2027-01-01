import Std

/-!
Finite operating policies. Each condition has a true set of feasible actions
between a certified subset and a possible superset. A reading reveals one
coordinate. The waiting charge uses the same integer scale as other costs.

The development assumes a stationary condition, truthful readings, additive
fees and delays, and correct cell classifications. It does not certify the
continuous solver, the TypeScript implementation or external actuation.
-/
namespace Fabric1.Choice

variable {W Q V A : Type}

structure Information (W Q V : Type) where
  signal : W → Q → V
  fee : Q → Nat
  delay : Q → Nat

inductive Rule (Q V A : Type) where
  | act (action : A)
  | read (probe : Q) (next : V → Rule Q V A)

def without (available : Q → Prop) (q : Q) : Q → Prop :=
  fun j => available j ∧ j ≠ q

/-- A probe must be permitted and can occur only once on a path. -/
def Permitted (available : Q → Prop) : Rule Q V A → Prop
  | .act _ => True
  | .read q next => available q ∧ ∀ v, Permitted (without available q) (next v)

structure Receipt (A : Type) where
  action : A
  fee : Nat
  wait : Nat

def add (bill delay : Nat) (r : Receipt A) : Receipt A :=
  ⟨r.action, bill + r.fee, delay + r.wait⟩

/-- Evaluation has no access to an index or to unrequested coordinates. -/
def run (signal : Q → V) (fee elapsed : Q → Nat) : Rule Q V A → Receipt A
  | .act a => ⟨a, 0, 0⟩
  | .read q next => add (fee q) (elapsed q) (run signal fee elapsed (next (signal q)))

theorem hidden (x y : Q → V) (fee elapsed : Q → Nat)
    (available : Q → Prop) (rule : Rule Q V A)
    (ok : Permitted available rule) (same : ∀ q, available q → x q = y q) :
    run x fee elapsed rule = run y fee elapsed rule := by
  induction rule generalizing available with
  | act a => rfl
  | read q next ih =>
    rw [Permitted] at ok
    rw [run, run, same q ok.1]
    exact congrArg (add (fee q) (elapsed q))
      (ih (y q) _ (ok.2 (y q)) (fun j h => same j h.1))

theorem earlier (x : Q → V) (fee actual promised : Q → Nat)
    (rule : Rule Q V A) (onTime : ∀ q, actual q ≤ promised q) :
    (run x fee actual rule).action = (run x fee promised rule).action ∧
    (run x fee actual rule).fee = (run x fee promised rule).fee ∧
    (run x fee actual rule).wait ≤ (run x fee promised rule).wait := by
  induction rule with
  | act a => simp [run]
  | read q next ih =>
    obtain ⟨ha, hf, hw⟩ := ih (x q)
    simp only [run, add]
    exact ⟨ha, congrArg (fee q + ·) hf, Nat.add_le_add (onTime q) hw⟩

abbrev Eligibility (W A : Type) := W → A → Prop

/-- The overhead bound matters even if the comparison set is empty.
    Comparing to every eligible competitor is equivalent to comparing
    to the cheapest one when the finite set is nonempty. -/
def Meets (own rivals : Eligibility W A) (cost : W → A → Int)
    (w : W) (d : Receipt A) (deadline cap : Int) : Prop :=
  own w d.action ∧ d.wait ≤ deadline ∧ (d.fee : Int) + d.wait ≤ cap ∧
  ∀ a, rivals w a → cost w d.action + d.fee + d.wait ≤ cap + cost w a

def Covers (info : Information W Q V) (own rivals : Eligibility W A)
    (cost : W → A → Int) (region : W → Prop) (deadline cap : Int)
    (rule : Rule Q V A) : Prop :=
  ∀ w, region w → Meets own rivals cost w
    (run (info.signal w) info.fee info.delay rule) deadline cap

def Possible (info : Information W Q V) (available : Q → Prop)
    (own rivals : Eligibility W A) (cost : W → A → Int) (region : W → Prop)
    (deadline cap : Int) : Prop :=
  ∃ rule, Permitted available rule ∧ Covers info own rivals cost region deadline cap rule

theorem earlier_meets (own rivals : Eligibility W A) (cost : W → A → Int)
    (w : W) (deadline cap : Int) (x : Q → V) (fee actual promised : Q → Nat)
    (rule : Rule Q V A) (onTime : ∀ q, actual q ≤ promised q)
    (ok : Meets own rivals cost w (run x fee promised rule) deadline cap) :
    Meets own rivals cost w (run x fee actual rule) deadline cap := by
  obtain ⟨ha, hf, hw⟩ := earlier x fee actual promised rule onTime
  obtain ⟨hx, ht, hm, hc⟩ := ok
  simp only [Meets, ha, hf]
  refine ⟨hx, by omega, by omega, ?_⟩
  intro a h
  have := hc a h
  omega

theorem relax (info : Information W Q V) (available : Q → Prop)
    (own own' rivals rivals' : Eligibility W A) (cost : W → A → Int)
    (reg : W → Prop) (t b : Int) (allow : ∀ w a, own w a → own' w a)
    (narrow : ∀ w a, rivals' w a → rivals w a) :
    Possible info available own rivals cost reg t b →
    Possible info available own' rivals' cost reg t b := by
  rintro ⟨rule, ok, cert⟩
  refine ⟨rule, ok, ?_⟩
  intro w inside
  obtain ⟨h, ht, hb, test⟩ := cert w inside
  exact ⟨allow w _ h, ht, hb, fun a h' => test a (narrow w a h')⟩

/-- For each deadline and regret cap, the pessimistic test is sufficient
    and the optimistic test is necessary. This also covers infeasible
    conditions and policies which stop on different branches. -/
theorem sandwich (info : Information W Q V) (available : Q → Prop)
    (certain truth possible : Eligibility W A) (cost : W → A → Int)
    (reg : W → Prop) (t b : Int)
    (sound : ∀ w a, certain w a → truth w a)
    (complete : ∀ w a, truth w a → possible w a) :
    (Possible info available certain possible cost reg t b →
     Possible info available truth truth cost reg t b) ∧
    (Possible info available truth truth cost reg t b →
     Possible info available possible certain cost reg t b) :=
  ⟨relax _ _ _ _ _ _ _ _ _ _ sound complete, relax _ _ _ _ _ _ _ _ _ _ complete sound⟩

theorem charge (own rivals : Eligibility W A) (cost : W → A → Int)
    (w : W) (d : Receipt A) (fee delay : Nat) (t b : Int) :
    Meets own rivals cost w (add fee delay d) t b ↔
    Meets own rivals cost w d (t - delay) (b - fee - delay) := by
  simp only [Meets, add, Int.natCast_add]
  constructor <;> rintro ⟨h, ht, hb, hq⟩ <;>
    refine ⟨h, by omega, by omega, ?_⟩ <;>
    intro a ha <;> have := hq a ha <;> omega

/-- Fix a first reading. For the worst-case objective, every child can
    plan independently with the same residual time and regret allowance.
    No cost or observation is shared between mutually exclusive children. -/
theorem split (info : Information W Q V) (available : Q → Prop)
    (own rivals : Eligibility W A) (cost : W → A → Int)
    (reg : W → Prop) (t b : Int) (q : Q) :
    (∃ next, Permitted available (.read q next : Rule Q V A) ∧
      Covers info own rivals cost reg t b (.read q next)) ↔
    available q ∧ ∀ v, Possible info (without available q) own rivals cost
      (fun w => reg w ∧ info.signal w q = v) (t - info.delay q) (b - info.fee q - info.delay q) := by
  constructor
  · rintro ⟨next, ok, good⟩
    rw [Permitted] at ok
    refine ⟨ok.1, ?_⟩
    intro v
    refine ⟨next v, ok.2 v, ?_⟩
    rintro w ⟨inside, rfl⟩
    have h := good w inside
    rw [run, charge] at h
    exact h
  · rintro ⟨allowed, decisions⟩
    let next := fun v => Classical.choose (decisions v)
    have spec := fun v => Classical.choose_spec (decisions v)
    refine ⟨next, ?_, ?_⟩
    · rw [Permitted]
      exact ⟨allowed, fun v => (spec v).1⟩
    · intro w inside
      rw [run, charge]
      exact (spec (info.signal w q)).2 w ⟨inside, rfl⟩

#print axioms hidden
#print axioms earlier_meets
#print axioms sandwich
#print axioms split

end Fabric1.Choice
