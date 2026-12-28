import Std

/-!
Conservation for an ordered sequence of interventions and a second order
decomposition. With scaled integer observations the identities are exact.
They hold for every order separately, hence for any list of admissible
orders, including orders which keep a subsystem contiguous. The pair term
uses the prefix *before the earlier* intervention. No assumptions about a
simulator, floating point tolerances or the order enumerator are made.
-/
namespace Fabric1.Contributions

variable {S : Type} (add : S → Nat → S) (score : S → Int)

def afterAll (s : S) : List Nat → S
  | [] => s
  | x :: xs => afterAll (add s x) xs

def step (s : S) (x : Nat) := score (add s x) - score s

def gain (s : S) : List Nat → Int
  | [] => 0
  | x :: xs => step add score s x + gain (add s x) xs

def alone (s : S) : List Nat → Int
  | [] => 0
  | x :: xs => step add score s x + alone s xs

def mixed (s : S) (x y : Nat) :=
  step add score (add s x) y - step add score s y

def interactions (s : S) (x : Nat) : List Nat → Int
  | [] => 0
  | y :: ys => mixed add score s x y + interactions s x ys

def pairs (s : S) : List Nat → Int
  | [] => 0
  | x :: xs => interactions add score s x xs + pairs (add s x) xs

theorem symmetric (commutes : ∀ s x y, add (add s x) y = add (add s y) x)
    (s : S) (x y : Nat) : mixed add score s x y = mixed add score s y x := by
  unfold mixed step
  rw [commutes s x y]
  omega

theorem telescope (s : S) (xs : List Nat) :
    gain add score s xs = score (afterAll add s xs) - score s := by
  induction xs generalizing s with
  | nil => simp [gain, afterAll]
  | cons x xs ih =>
    rw [gain, afterAll, ih]
    unfold step
    omega

theorem shift (s : S) (x : Nat) (xs : List Nat) :
    interactions add score s x xs =
      alone add score (add s x) xs - alone add score s xs := by
  induction xs with
  | nil => simp [interactions, alone]
  | cons y ys ih =>
    rw [interactions, ih, alone, alone]
    unfold mixed
    omega

theorem split (s : S) (xs : List Nat) :
    alone add score s xs + pairs add score s xs = gain add score s xs := by
  induction xs generalizing s with
  | nil => simp [alone, pairs, gain]
  | cons x xs ih =>
    rw [alone, pairs, shift, gain, ← ih]
    omega

theorem block (s : S) (xs : List Nat) (parent : Nat)
    (agree : score (add s parent) = score (afterAll add s xs)) :
    step add score s parent = gain add score s xs ∧
    step add score s parent = alone add score s xs + pairs add score s xs := by
  rw [split, telescope]
  simp [step, agree]

theorem weighted (s : S) (target : Int) (orders : List (Nat × List Nat))
    (finish : ∀ item ∈ orders, score (afterAll add s item.2) = target) :
    (orders.map (fun item => (item.1 : Int) *
      (alone add score s item.2 + pairs add score s item.2))).sum =
      (orders.map (fun item => (item.1 : Int))).sum * (target - score s) := by
  induction orders with
  | nil => simp
  | cons item tail ih =>
    have visit := finish item (by simp)
    have rest := ih (by
      intro x h
      exact finish x (List.mem_cons_of_mem _ h))
    simp only [List.map_cons, List.sum_cons]
    rw [rest, split, telescope, visit, Int.add_mul]

end Fabric1.Contributions
