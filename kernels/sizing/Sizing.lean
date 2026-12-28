import Std

/-!
# Sizing a finite hierarchy

A summary describes a nonempty class of labelled installations with one
boundary value. Alternatives are disjoint. Sibling choices are independent
and prices add. All operations use unbounded natural numbers. The lemmas
concern this algebra and the declared regional rules only.
-/
namespace Fabric1.Sizing

structure Bag where
  mass : Nat
  cost : Nat
  optimum : Nat
  deriving DecidableEq

def union (a b : Bag) : Bag :=
  ⟨a.mass + b.mass, min a.cost b.cost,
   if a.cost < b.cost then a.optimum else
   if b.cost < a.cost then b.optimum else a.optimum + b.optimum⟩

def join (a b : Bag) : Bag :=
  ⟨a.mass * b.mass, a.cost + b.cost, a.optimum * b.optimum⟩

theorem join_comm (a b : Bag) : join a b = join b a := by
  simp [join, Nat.mul_comm, Nat.add_comm]

theorem join_assoc (a b c : Bag) : join (join a b) c = join a (join b c) := by
  simp [join, Nat.mul_assoc, Nat.add_assoc]

/-- An ancestor adding the same sibling cannot distinguish whether it
    received the two compatible summaries together or separately. -/
theorem merge_before_parent (a b c : Bag) :
    join (union a b) c = union (join a c) (join b c) := by
  simp only [join, union, Bag.mk.injEq]
  refine ⟨Nat.add_mul _ _ _, by omega, ?_⟩
  have ab : (a.cost + c.cost < b.cost + c.cost) ↔ (a.cost < b.cost) := by omega
  have ba : (b.cost + c.cost < a.cost + c.cost) ↔ (b.cost < a.cost) := by omega
  simp only [ab, ba]
  by_cases h : a.cost < b.cost
  · simp only [ite_eq_left h]
  · by_cases k : b.cost < a.cost
    · simp only [ite_eq_right h, ite_eq_left k]
    · simp only [ite_eq_right h, ite_eq_right k, Nat.add_mul]

theorem merge_either_child (a b c : Bag) :
    join a (union b c) = union (join a b) (join a c) := by
  rw [join_comm, merge_before_parent, join_comm b, join_comm c]

theorem both_boundaries (a b c d : Bag) :
    join (union a b) (union c d) =
      union (union (join a c) (join a d)) (union (join b c) (join b d)) := by
  rw [merge_before_parent, merge_either_child, merge_either_child]

def valid (b : Bag) : Prop := 0 < b.optimum ∧ b.optimum ≤ b.mass
theorem union_valid (a b : Bag) (ha : valid a) (hb : valid b) : valid (union a b) := by
  unfold valid at *
  simp [union]
  split <;> (try split) <;> omega
theorem join_valid (a b : Bag) (ha : valid a) (hb : valid b) : valid (join a b) :=
  ⟨Nat.mul_pos ha.1 hb.1, Nat.mul_le_mul ha.2 hb.2⟩

/- The installed fleet has four unit types. Every region has eight
   independently labelled positions. All power figures are watts. -/
structure Region where
  installed : Nat
  eco : Nat
  plus : Nat
  fast : Nat
  deriving DecidableEq

def slots (r : Region) := r.installed + r.eco + r.plus + r.fast
def capacity (r : Region) := 10*r.installed + 12*r.eco + 14*r.plus + 16*r.fast
def price (r : Region) := r.eco + 3*r.plus + 6*r.fast
def watts (r : Region) := 1000*r.installed + 1200*r.eco + 1550*r.plus + 2000*r.fast

def inland : Region := ⟨0,7,1,0⟩
def coast : Region := ⟨0,4,4,0⟩

/-- At most six hours at a constant excess processing rate, expressed in
    hundredths of one job/h, must suffice to remove ten jobs. This is
    arithmetic on the requirement, not a proof of the continuous model. -/
theorem clearing_requirement (c : Nat) :
    (6 * (100*c) ≥ 6*9600+1000 ↔ c ≥ 98) ∧
    (6 * (100*c) ≥ 6*10080+1000 ↔ c ≥ 103) := by omega

theorem inland_bound (r : Region) (h : slots r = 8) (q : capacity r ≥ 98) :
    10 ≤ price r ∧ 9950 ≤ watts r ∧ (price r = 10 → r = inland) := by
  cases r
  simp [slots, capacity, price, watts, inland] at *
  omega

theorem coast_bound (r : Region) (h : slots r = 8) (q : capacity r ≥ 103) :
    16 ≤ price r ∧ 11000 ≤ watts r ∧ (price r = 16 → r = coast) := by
  cases r
  simp [slots, capacity, price, watts, coast] at *
  omega

def cost (n e s w : Region) := price n + price e + price s + price w
def power (n e s w : Region) := watts n + watts e + watts s + watts w
def meets (n e s w : Region) : Prop :=
  slots n = 8 ∧ slots e = 8 ∧ slots s = 8 ∧ slots w = 8 ∧
  capacity n ≥ 98 ∧ capacity e ≥ 103 ∧ capacity s ≥ 98 ∧ capacity w ≥ 103

theorem lower_bound (n e s w : Region) (h : meets n e s w) :
    52 ≤ cost n e s w ∧ 41900 ≤ power n e s w ∧
    (cost n e s w = 52 → n = inland ∧ e = coast ∧ s = inland ∧ w = coast) := by
  obtain ⟨hn,he,hs,hw,qn,qe,qs,qw⟩ := h
  have a := inland_bound n hn qn
  have b := coast_bound e he qe
  have c := inland_bound s hs qs
  have d := coast_bound w hw qw
  unfold cost power
  refine ⟨by omega, by omega, ?_⟩
  intro equal
  exact ⟨a.2.2 (by omega),b.2.2 (by omega),c.2.2 (by omega),d.2.2 (by omega)⟩

theorem attainable :
    meets inland coast inland coast ∧ cost inland coast inland coast = 52 ∧
    power inland coast inland coast = 41900 := by
  unfold meets
  decide

theorem exists_under_cap (cap : Nat) :
    (∃ n e s w : Region, meets n e s w ∧ power n e s w ≤ cap) ↔ 41900 ≤ cap := by
  constructor
  · rintro ⟨n,e,s,w,h,k⟩
    exact Nat.le_trans (lower_bound n e s w h).2.1 k
  · intro h
    exact ⟨inland,coast,inland,coast,attainable.1,by rw [attainable.2.2]; exact h⟩

end Fabric1.Sizing
