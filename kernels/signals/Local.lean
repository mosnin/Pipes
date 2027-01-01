import Std

/-!
# Local decisions from a consistent broadcast

Control and channel indices are arbitrary. Categories may have different
meanings for each signal. The integer inequalities model cleared denominators.
These theorems cover information flow and inclusion in the conditioned box.
They assume a common round, correct sensor bounds and a separate proof of
each cell's requirements. They do not certify an implementation or device.
-/
namespace Fabric1.Signals

variable {S C V : Type}

def choose (visible : C → S → Prop)
    (localRule : (c : C) → ((s : S) → visible c s → Nat) → V)
    (c : C) (packet : S → Nat) : V :=
  localRule c (fun s _ => packet s)

theorem same_observation_same_command
    (visible : C → S → Prop)
    (localRule : (c : C) → ((s : S) → visible c s → Nat) → V)
    (c : C) (a b : S → Nat)
    (agrees : ∀ s, visible c s → a s = b s) :
    choose visible localRule c a = choose visible localRule c b := by
  unfold choose
  apply congrArg (localRule c)
  funext s h
  exact agrees s h

-- No hidden entry of a private packet affects this allocation. When every
-- subscriber agrees on the category of each subscribed channel, safety of
-- the broadcast solution also holds for the locally computed solution.
theorem consistent_execution
    (visible : C → S → Prop)
    (localRule : (c : C) → ((s : S) → visible c s → Nat) → V)
    (broadcast : S → Nat) (packets : C → S → Nat)
    (agrees : ∀ c s, visible c s → packets c s = broadcast s)
    (safe : (C → V) → Prop)
    (valid : safe (fun c => choose visible localRule c broadcast)) :
    safe (fun c => choose visible localRule c (packets c)) := by
  have equal : (fun c => choose visible localRule c (packets c)) =
      (fun c => choose visible localRule c broadcast) := by
    funext c
    exact same_observation_same_command visible localRule c _ _ (agrees c)
  rw [equal]
  exact valid

theorem true_in_cell
    (lower upper lo hi reported sensed actual err drift : Int)
    (bin : lower ≤ reported ∧ reported ≤ upper)
    (error : sensed - err ≤ reported ∧ reported ≤ sensed + err)
    (motion : sensed - drift ≤ actual ∧ actual ≤ sensed + drift)
    (domain : lo ≤ actual ∧ actual ≤ hi) :
    max lo (lower - (err + drift)) ≤ actual ∧
    actual ≤ min hi (upper + (err + drift)) := by
  omega

-- A budget test can remove a design from the comparison only when the
-- information fees alone exceed its budget. No statistical assumptions.
theorem least_total {I P : Type} (affordable : I → Prop)
    (feasible : I → P → Prop) (price : I → P → Int) (fee bound : I → Int)
    (key : I) (choice : P)
    (candidate : affordable key ∧ feasible key choice)
    (tight : price key choice = bound key)
    (lower : ∀ i p, affordable i → feasible i p → bound i ≤ price i p)
    (minimum : ∀ i p, affordable i → feasible i p →
      bound key + fee key ≤ bound i + fee i) :
    (affordable key ∧ feasible key choice) ∧
    ∀ i p, affordable i → feasible i p →
      price key choice + fee key ≤ price i p + fee i := by
  refine ⟨candidate, ?_⟩
  intro i p budget allowed
  have h := lower i p budget allowed
  have m := minimum i p budget allowed
  omega

end Fabric1.Signals
