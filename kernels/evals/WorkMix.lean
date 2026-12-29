import Std

/-!
# A certificate for reweighting observed groups

Scale rates and mass by their respective common denominators. For an
upper bound, loss is the gap to the greatest score. For a lower bound,
loss is the gap above the least score. In both cases a competing mix has
to reduce nonnegative loss. The allowance bounds the total removed mass.
With conserved mass this is half the sum of absolute changes.

The statements certify the integer dual check. They do not certify the
input data, JavaScript implementation or any statistical assumptions.
-/

namespace WorkMix

structure Group where
  initial : Nat
  final : Nat
  loss : Nat

def removed (g : Group) := g.initial - g.final
def penalty (price : Nat) (g : Group) := (g.loss - price) * g.initial
def before (g : Group) := g.loss * g.initial
def after (g : Group) := g.loss * g.final

theorem per_group (g : Group) (price : Nat) :
    before g ≤ after g + price * removed g + penalty price g := by
  unfold before after penalty removed
  have unit_bound : g.loss ≤ price + (g.loss - price) := by omega
  have restored : g.initial ≤ g.final + (g.initial - g.final) := by omega
  have bounded : g.initial - g.final ≤ g.initial := by omega
  calc
    _ ≤ g.loss * (g.final + (g.initial - g.final)) := Nat.mul_le_mul_left _ restored
    _ = g.loss * g.final + g.loss * (g.initial - g.final) := Nat.mul_add _ _ _
    _ ≤ g.loss * g.final + (price + (g.loss - price)) * (g.initial - g.final) :=
      Nat.add_le_add_left (Nat.mul_le_mul_right _ unit_bound) _
    _ = g.loss * g.final + price * (g.initial - g.final) +
        (g.loss - price) * (g.initial - g.final) := by rw [Nat.add_mul, Nat.add_assoc]
    _ ≤ _ := Nat.add_le_add_left (Nat.mul_le_mul_left _ bounded) _

def total (f : Group → Nat) (xs : List Group) := (xs.map f).sum

theorem aggregate (xs : List Group) (price : Nat) :
    total before xs ≤ total after xs + price * total removed xs +
      total (penalty price) xs := by
  induction xs with
  | nil => simp [total]
  | cons g rest ih =>
    have h := per_group g price
    simp only [total, List.map_cons, List.sum_cons, Nat.mul_add] at ih ⊢
    omega

theorem weak_dual (xs : List Group) (budget price : Nat)
    (allowed : total removed xs ≤ budget) :
    total before xs ≤ total after xs + price * budget + total (penalty price) xs := by
  have h := aggregate xs price
  have m := Nat.mul_le_mul_left price allowed
  omega

def SameInput (a b : List Group) :=
  a.map (fun g => (g.initial, g.loss)) = b.map (fun g => (g.initial, g.loss))

theorem equal_inputs (a b : List Group) (h : SameInput a b) (price : Nat) :
    total before a = total before b ∧
    total (penalty price) a = total (penalty price) b := by
  have h₁ := congrArg (fun xs : List (Nat × Nat) =>
    (xs.map (fun item => item.2 * item.1)).sum) h
  have h₂ := congrArg (fun xs : List (Nat × Nat) =>
    (xs.map (fun item => (item.2 - price) * item.1)).sum) h
  simp only [List.map_map, Function.comp_def] at h₁ h₂
  exact ⟨h₁, h₂⟩

theorem optimal (chosen alternative : List Group) (budget price : Nat)
    (same : SameInput chosen alternative)
    (allowed : total removed alternative ≤ budget)
    (tight : total before chosen =
      total after chosen + price * budget + total (penalty price) chosen) :
    total after chosen ≤ total after alternative := by
  obtain ⟨e, f⟩ := equal_inputs chosen alternative same price
  have h := weak_dual alternative budget price allowed
  omega

end WorkMix
