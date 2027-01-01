import Std

/-!
A model of the evidence used by one handoff decision. `Job` indexes
installed jobs, `Seat` indexes required assignments and `Principal` names
the reporting identity. Times here are model ticks. Admission to this log
assumes the service already checked the project, version, ticket, task,
lease, capability and unit. This model says nothing about network delivery,
physical correctness or authentication.
-/
namespace Fabric1.Handoff

variable {Job Seat Principal : Type}

structure Receipt (Seat Principal : Type) where
  seat : Seat
  actor : Principal
  atTick : Nat

abbrev Ledger (Seat Principal : Type) := Receipt Seat Principal → Prop

def insert (l : Ledger Seat Principal) (v : Receipt Seat Principal) :
    Ledger Seat Principal := fun r => r = v ∨ l r

def extendsLog (l m : Ledger Seat Principal) := ∀ r, l r → m r

theorem insert_commutes (l : Ledger Seat Principal) (u v : Receipt Seat Principal) :
    insert (insert l u) v = insert (insert l v) u := by
  funext r
  apply propext
  change (r = v ∨ r = u ∨ l r) ↔ (r = u ∨ r = v ∨ l r)
  exact or_left_comm

theorem replay_same (l : Ledger Seat Principal) (u : Receipt Seat Principal) :
    insert (insert l u) u = insert l u := by
  funext r
  apply propext
  simp only [insert, ← or_assoc, or_self]

def evidence (rs : List (Receipt Seat Principal)) : Ledger Seat Principal :=
  fun r => r ∈ rs

theorem permutation_invariant {xs ys : List (Receipt Seat Principal)}
    (order : xs.Perm ys) : evidence xs = evidence ys := by
  funext r
  exact propext order.mem_iff

structure Ready (job : Seat → Job) (who : Principal) (l : Ledger Seat Principal) : Prop where
  present : ∀ seat, ∃ r, l r ∧ r.seat = seat
  independent : ∀ r, l r → r.actor ≠ who
  separate : ∀ r s, l r → l s → r.actor = s.actor → r.seat = s.seat
  agree : ∀ r s, l r → l s → job r.seat = job s.seat → r.atTick = s.atTick

def Matches (job : Seat → Job) (l : Ledger Seat Principal) (ticks : Job → Nat) :=
  ∀ r, l r → ticks (job r.seat) = r.atTick

def Allows (job : Seat → Job) (who : Principal) (l : Ledger Seat Principal)
    (policy : (Job → Nat) → Nat) (time : Nat) : Prop :=
  Ready job who l ∧ ∃ ticks, Matches job l ticks ∧ time = policy ticks

variable {job : Seat → Job} {who : Principal} {l m : Ledger Seat Principal}

theorem disagreement_stops (more : extendsLog l m)
    (a b : Receipt Seat Principal) (ha : l a) (hb : l b)
    (same : job a.seat = job b.seat) (diff : a.atTick ≠ b.atTick) :
    ¬ Ready job who m :=
  fun ok => diff (ok.agree a b (more a ha) (more b hb) same)

theorem self_review_stops (a : Receipt Seat Principal) (ha : l a)
    (same : a.actor = who) : ¬ Ready job who l :=
  fun ok => ok.independent a ha same

theorem two_seats_stop (a b : Receipt Seat Principal) (ha : l a) (hb : l b)
    (same : a.actor = b.actor) (diff : a.seat ≠ b.seat) :
    ¬ Ready job who l :=
  fun ok => diff (ok.separate a b ha hb same)

theorem no_missing_seat (s : Seat) (missing : ∀ r, l r → r.seat ≠ s) :
    ¬ Ready job who l := by
  intro ok
  obtain ⟨r, hr, eq⟩ := ok.present s
  exact missing r hr eq

-- Every installed job has at least one assigned seat.
def Covered (job : Seat → Job) := ∀ j, ∃ seat, job seat = j

theorem every_job (covered : Covered job) (ready : Ready job who l)
    (j : Job) : ∃ r, l r ∧ job r.seat = j := by
  obtain ⟨s, h⟩ := covered j
  obtain ⟨r, hr, eq⟩ := ready.present s
  exact ⟨r, hr, (congrArg job eq).trans h⟩

theorem can_compute (covered : Covered job) (ready : Ready job who l)
    (policy : (Job → Nat) → Nat) : ∃ time, Allows job who l policy time := by
  let witness := every_job covered ready
  let row := fun j => Classical.choose (witness j)
  let ticks := fun j => (row j).atTick
  refine ⟨policy ticks, ready, ticks, ?_, rfl⟩
  intro r hr
  have fact : l (row (job r.seat)) ∧ job (row (job r.seat)).seat = job r.seat :=
    Classical.choose_spec (witness (job r.seat))
  exact ready.agree _ r fact.1 hr fact.2

-- A complete history fixes every decision that depends on its observed
-- job times alone. Later compatible evidence cannot change that decision.
theorem stable_launch (covered : Covered job) (more : extendsLog l m)
    {policy : (Job → Nat) → Nat} {a b : Nat}
    (first : Allows job who l policy a) (later : Allows job who m policy b) :
    a = b := by
  obtain ⟨ready, x, hx, rfl⟩ := first
  obtain ⟨_, y, hy, rfl⟩ := later
  apply congrArg policy
  funext j
  obtain ⟨r, hr, eq⟩ := every_job covered ready j
  rw [← eq, hx r hr, hy r (more r hr)]

theorem arrival_order_irrelevant (covered : Covered job)
    {xs ys : List (Receipt Seat Principal)} (order : xs.Perm ys)
    {policy : (Job → Nat) → Nat} {a b : Nat}
    (first : Allows job who (evidence xs) policy a)
    (second : Allows job who (evidence ys) policy b) : a = b := by
  rw [← permutation_invariant order] at second
  exact stable_launch covered (fun _ h => h) first second

end Fabric1.Handoff
