import Std

/-!
Inspection decisions and priority service. Time runs backwards in
`cost`: an index counts inspections remaining after this one. A transition
is for a complete period in which the priority ranking is held fixed.
The weights and immediate downtime rewards below are exact rationals.

This file proves the decision principle given an aggregated kernel. It
does not derive transition probabilities from rates, check the generator
or bound floating point arithmetic. These require separate evidence.
-/
namespace Fabric1.Repair

def assign : Nat → List Nat → List Nat
  | _, [] => []
  | teams, n :: rest => min teams n :: assign (teams - n) rest

theorem assign_preserves_length (ns : List Nat) (teams : Nat) :
    (assign teams ns).length = ns.length := by
  induction ns generalizing teams with
  | nil => rfl
  | cons n ns ih => simp [assign, ih]

inductive Fits : List Nat → List Nat → Prop
  | nil : Fits [] []
  | cons {m n : Nat} {ms ns : List Nat} : m ≤ n → Fits ms ns → Fits (m :: ms) (n :: ns)

theorem assignment_fits (ns : List Nat) (teams : Nat) :
    Fits (assign teams ns) ns := by
  induction ns generalizing teams with
  | nil => exact .nil
  | cons n ns ih =>
    change Fits (min teams n :: _) (n :: ns)
    exact .cons (Nat.min_le_right _ _) (ih _)

theorem assigned (ns : List Nat) (teams : Nat) :
    (assign teams ns).sum = min teams ns.sum := by
  induction ns generalizing teams with
  | nil => simp [assign]
  | cons n ns ih =>
    simp only [assign, List.sum_cons, ih]
    omega

theorem waiting (ns : List Nat) (teams : Nat) :
    ns.sum - (assign teams ns).sum = ns.sum - teams := by
  rw [assigned]
  omega

-- A priority prefix always has first claim on the available crews.
theorem priority_prefix (urgent later : List Nat) (teams : Nat) :
    (assign teams (urgent ++ later)).take urgent.length = assign teams urgent := by
  induction urgent generalizing teams with
  | nil => simp [assign]
  | cons n ns ih => simp [assign, ih]

theorem no_priority_inversion (urgent later : List Nat) (teams : Nat)
    (busy : teams ≤ urgent.sum) :
    ((assign teams (urgent ++ later)).take urgent.length).sum = teams := by
  rw [priority_prefix, assigned]
  omega

variable {S X A : Type}

structure Edge (S : Type) where
  dest : S
  weight : Rat
  positive : 0 ≤ weight

def weighted (v : S → Rat) : List (Edge S) → Rat
  | [] => 0
  | e :: es => e.weight * v e.dest + weighted v es

theorem weighted_monotone {u v : S → Rat} (h : ∀ s, u s ≤ v s)
    (es : List (Edge S)) :
    weighted u es ≤ weighted v es := by
  induction es with
  | nil => exact Rat.le_refl
  | cons e es ih =>
    simp only [weighted]
    apply Rat.le_trans (b := e.weight * v e.dest + weighted u es)
    · rw [Rat.add_comm _ (weighted u es), Rat.add_comm _ (weighted u es)]
      exact Rat.add_le_add_left.mpr (Rat.mul_le_mul_of_nonneg_left (h _) e.positive)
    · exact Rat.add_le_add_left.mpr ih

structure Kernel (S A : Type) where
  loss : S → A → Rat
  edges : S → A → List (Edge S)

def score (m : Kernel S A) (v : S → Rat) (s : S) (a : A) :=
  m.loss s a + weighted v (m.edges s a)

theorem score_monotone (m : Kernel S A) {u v : S → Rat} (h : ∀ s, u s ≤ v s)
    (s : S) (a : A) : score m u s a ≤ score m v s a :=
  Rat.add_le_add_left.mpr (weighted_monotone h _)

abbrev Policy (S A : Type) := Nat → S → A

def cost (m : Kernel S A) (p : Policy S A) : Nat → S → Rat
  | 0, _ => 0
  | n+1, s => score m (cost m p n) s (p n s)

def optimal_step (m : Kernel S A) (p : Policy S A) : Prop :=
  ∀ n s a, cost m p (n+1) s ≤ score m (cost m p n) s a

theorem optimal_over_all_reviews (m : Kernel S A) (p q : Policy S A)
    (h : optimal_step m p) (n : Nat) :
    ∀ s, cost m p n s ≤ cost m q n s := by
  induction n with
  | zero => intro s; exact Rat.le_refl
  | succ n ih =>
    intro s
    exact Rat.le_trans (h n s (q n s)) (score_monotone m ih s (q n s))

theorem dominates_fixed (m : Kernel S A) (p : Policy S A) (h : optimal_step m p)
    (a : A) (n : Nat) (s : S) :
    cost m p n s ≤ cost m (fun _ _ => a) n s :=
  optimal_over_all_reviews m p _ h n s

-- An explicit lumpability obligation. Every permitted ranking has the
-- same immediate loss and the same induced ending distribution for all
-- labelled configurations in the block. Equal rates alone do not suffice.
structure Agreement (full : Kernel X A) (reduced : Kernel S A) (block : X → S) : Prop where
  loss : ∀ x a, full.loss x a = reduced.loss (block x) a
  rows : ∀ (v : S → Rat) x a,
    weighted (v ∘ block) (full.edges x a) = weighted v (reduced.edges (block x) a)

def liftPlan (block : X → S) (p : Policy S A) : Policy X A :=
  fun n x => p n (block x)

variable {full : Kernel X A} {reduced : Kernel S A} {block : X → S}

theorem score_matches (ok : Agreement full reduced block)
    (v : S → Rat) (x : X) (a : A) :
    score full (v ∘ block) x a = score reduced v (block x) a := by
  unfold score
  rw [ok.loss, ok.rows]

theorem same_cost (ok : Agreement full reduced block) (p : Policy S A)
    (n : Nat) : cost full (liftPlan block p) n = cost reduced p n ∘ block := by
  induction n with
  | zero => rfl
  | succ n ih =>
    funext x
    simp only [cost, Function.comp_apply]
    rw [ih]
    exact score_matches ok _ x (p n (block x))

-- Compare even to policies that can distinguish every labelled part.
theorem compression_preserves_optimality (ok : Agreement full reduced block)
    (p : Policy S A) (h : optimal_step reduced p) (q : Policy X A)
    (n : Nat) : ∀ x, cost reduced p n (block x) ≤ cost full q n x := by
  induction n with
  | zero => intro x; exact Rat.le_refl
  | succ n ih =>
    intro x
    apply Rat.le_trans (h n (block x) (q n x))
    rw [← score_matches ok]
    exact score_monotone full (u := cost reduced p n ∘ block) ih x (q n x)

end Fabric1.Repair
