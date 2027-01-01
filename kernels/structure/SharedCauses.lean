import Std

/-!
# Shared failures in an installed directed system

A route is a sequence of installed wire ranks. The bound is parametric in
the route predicate. No restrictions on how event memberships intersect,
or on the number of times a route can pass through the same event.
All costs and path charges are natural numbers.

These theorems certify the witness rules, not graph construction, the
implementation of search or the physical validity of the user's events.
-/
namespace SharedCauses

abbrev Path := List Nat
structure Cause where
  removes : Nat → Bool
  cost : Nat
structure Charge where
  path : Path
  weight : Nat

def hits (c : Cause) (p : Path) := p.any c.removes
def breaks (route : Path → Prop) (events : List Cause) : Prop :=
  ∀ p, route p → ∃ c ∈ events, hits c p = true

def total {α : Type} (items : List α) (f : α → Nat) := (items.map f).sum

theorem add_total {α : Type} (xs : List α) (f g : α → Nat) :
    total xs (fun x => f x + g x) = total xs f + total xs g := by
  induction xs with
  | nil => simp [total]
  | cons a xs ih =>
    simp only [total, List.map_cons, List.sum_cons] at *
    omega

theorem sum_le {α : Type} (xs : List α) (f g : α → Nat)
    (h : ∀ x ∈ xs, f x ≤ g x) : total xs f ≤ total xs g := by
  induction xs with
  | nil => simp [total]
  | cons a xs ih =>
    have ha := h a (by simp)
    have hr := ih (fun x hx => h x (List.mem_cons_of_mem a hx))
    simp only [total, List.map_cons, List.sum_cons] at *
    omega

-- The cost is debited once per cause, even if it removes multiple steps.
def debit (q : Charge) (c : Cause) := if hits c q.path then q.weight else 0
def load (qs : List Charge) (c : Cause) := total qs (fun q => debit q c)

theorem exchange (qs : List Charge) (cs : List Cause) :
    total qs (fun q => total cs (debit q)) = total cs (load qs) := by
  induction qs with
  | nil =>
    induction cs with
    | nil => rfl
    | cons c cs ih =>
      simp only [total, List.map_cons, List.sum_cons] at *
      change 0 = 0 + _
      simpa using ih
  | cons q qs ih =>
    have a : load (q :: qs) = fun c => debit q c + load qs c := by
      funext c
      simp [load, total]
    rw [a, add_total]
    simp only [total, List.map_cons, List.sum_cons] at *
    omega

theorem paid (q : Charge) (cs : List Cause)
    (h : ∃ c ∈ cs, hits c q.path = true) : q.weight ≤ total cs (debit q) := by
  induction cs with
  | nil => simp at h
  | cons c cs ih =>
    obtain ⟨event, member, hit⟩ := h
    rcases List.mem_cons.mp member with rfl | tail
    · simp [total, debit, hit]
    · have e := ih ⟨event,tail,hit⟩
      simp only [total, List.map_cons, List.sum_cons] at *
      omega

theorem lower {route : Path → Prop} {qs : List Charge} {cs : List Cause}
    (paths : ∀ q ∈ qs, route q.path)
    (price : ∀ c ∈ cs, load qs c ≤ c.cost) (cut : breaks route cs) :
    total qs Charge.weight ≤ total cs Cause.cost := by
  calc
    _ ≤ total qs (fun q => total cs (debit q)) :=
      sum_le qs _ _ (fun q hq => paid q cs (cut q.path (paths q hq)))
    _ = total cs (load qs) := exchange qs cs
    _ ≤ _ := sum_le cs _ _ price

theorem optimal {route : Path → Prop} {qs : List Charge} {candidate : List Cause}
    (paths : ∀ q ∈ qs, route q.path) (cut : breaks route candidate)
    (meet : total qs Charge.weight = total candidate Cause.cost)
    (allowed : Cause → Prop) (budget : ∀ c, allowed c → load qs c ≤ c.cost)
    (valid : ∀ c ∈ candidate, allowed c) :
    breaks route candidate ∧ (∀ c ∈ candidate, allowed c) ∧
      ∀ other, (∀ c ∈ other, allowed c) → breaks route other →
        total candidate Cause.cost ≤ total other Cause.cost := by
  refine ⟨cut, valid, ?_⟩
  intro other admissible disconnects
  rw [← meet]
  exact lower paths (fun c h => budget c (admissible c h)) disconnects

theorem survivor {route : Path → Prop} {p : Path} (valid : route p)
    (allowed : Cause → Prop) (safe : ∀ c, allowed c → hits c p = false)
    (cs : List Cause) (ok : ∀ c ∈ cs, allowed c) : ¬ breaks route cs := by
  intro cut
  obtain ⟨c,hc,e⟩ := cut p valid
  rw [safe c (ok c hc)] at e
  contradiction

-- A branch fixes some events. Every residual path avoids the fixed
-- removals, so any extension of the cut has to pay its residual loads.
theorem extension {route : Path → Prop} {qs : List Charge} {fixed rest : List Cause}
    (paths : ∀ q ∈ qs, route q.path ∧ ∀ c ∈ fixed, hits c q.path = false)
    (price : ∀ c ∈ rest, load qs c ≤ c.cost)
    (cut : breaks route (fixed ++ rest)) :
    total fixed Cause.cost + total qs Charge.weight ≤ total (fixed ++ rest) Cause.cost := by
  let live := fun p => route p ∧ ∀ c ∈ fixed, hits c p = false
  have h : breaks live rest := by
    intro p ready
    obtain ⟨c,hc,hit⟩ := cut p ready.1
    rcases List.mem_append.mp hc with before | after
    · rw [ready.2 c before] at hit
      contradiction
    · exact ⟨c,after,hit⟩
  have e := lower (route := live) paths price h
  simp only [total, List.map_append, List.sum_append] at *
  omega

theorem branch (solutions : List Cause → Prop) (pivot : Cause) (left right : Nat)
    (includeBound : ∀ cs, solutions cs → pivot ∈ cs → left ≤ total cs Cause.cost)
    (excludeBound : ∀ cs, solutions cs → pivot ∉ cs → right ≤ total cs Cause.cost) :
    ∀ cs, solutions cs → min left right ≤ total cs Cause.cost := by
  intro cs ok
  by_cases h : pivot ∈ cs
  · exact Nat.le_trans (Nat.min_le_left _ _) (includeBound cs ok h)
  · exact Nat.le_trans (Nat.min_le_right _ _) (excludeBound cs ok h)

end SharedCauses
