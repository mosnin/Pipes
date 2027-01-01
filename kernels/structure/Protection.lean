import SharedCauses

/-!
# Least-cost protection across multiple directed services

A loss consists of an affordable group of simultaneous failures and a
boundary they remove. All installed routes for that service cross it.
A control may prevent whole events or shield individual wires.

The pricing argument is another instance of SharedCauses. Here its
"causes" denote controls and its "paths" enumerate the control targets
that can touch each loss. A hit is necessary. Feasibility is a separate
hypothesis that must cover every affordable failure, including losses
absent from the priced list.
-/
namespace Protection
open SharedCauses

structure System where
  route : Nat → List Nat → Prop
  tolerance : Nat → Nat
  cost : Nat → Nat
  removes : Nat → Nat → Prop

structure Loss where
  duty : Nat
  events : List Nat
  crossing : List Nat

def valid (s : System) (o : Loss) : Prop :=
  total o.events s.cost ≤ s.tolerance o.duty ∧
  (∀ p, s.route o.duty p → ∃ w ∈ p, w ∈ o.crossing) ∧
  (∀ w ∈ o.crossing, ∃ e ∈ o.events, s.removes e w)

-- Use distinct namespaces for event IDs and wire ranks.
def prevent (e : Nat) := 2 * e
def shield (w : Nat) := 2 * w + 1
def targets (o : Loss) := o.events.map prevent ++ o.crossing.map shield

def survives (s : System) (cs : List Cause) (events p : List Nat) : Prop :=
  ∀ w ∈ p, ∀ e ∈ events, s.removes e w →
    ∃ c ∈ cs, c.removes (prevent e) = true ∨ c.removes (shield w) = true

def feasible (s : System) (cs : List Cause) : Prop :=
  ∀ duty events, total events s.cost ≤ s.tolerance duty →
    ∃ p, s.route duty p ∧ survives s cs events p

theorem necessary {s : System} {cs : List Cause} {o : Loss}
    (loss : valid s o) (safe : feasible s cs) :
    ∃ c ∈ cs, hits c (targets o) = true := by
  obtain ⟨p, route, live⟩ := safe o.duty o.events loss.1
  obtain ⟨w, hw, cross⟩ := loss.2.1 p route
  obtain ⟨e, he, cut⟩ := loss.2.2 w cross
  obtain ⟨c, member, effect⟩ := live w hw e he cut
  refine ⟨c, member, List.any_eq_true.mpr ?_⟩
  rcases effect with a | b
  · exact ⟨prevent e, List.mem_append.mpr (.inl (List.mem_map_of_mem he)), a⟩
  · exact ⟨shield w, List.mem_append.mpr (.inr (List.mem_map_of_mem cross)), b⟩

theorem impossible {s : System} {o : Loss}
    (loss : valid s o) (allowed : Cause → Prop)
    (absent : ∀ c, allowed c → hits c (targets o) = false) :
    ∀ cs, (∀ c ∈ cs, allowed c) → ¬ feasible s cs := by
  intro cs admissible safe
  obtain ⟨c,hc,hit⟩ := necessary loss safe
  rw [absent c (admissible c hc)] at hit
  contradiction

def certified (s : System) (p : Path) := ∃ o, valid s o ∧ targets o = p

theorem covers {s : System} {cs : List Cause} (safe : feasible s cs) :
    breaks (certified s) cs := by
  intro p hp
  obtain ⟨o, loss, rfl⟩ := hp
  exact necessary loss safe

theorem required_bound {s : System} {qs : List Charge} {fixed rest : List Cause}
    (paths : ∀ q ∈ qs, certified s q.path ∧ ∀ c ∈ fixed, hits c q.path = false)
    (prices : ∀ c ∈ rest, load qs c ≤ c.cost)
    (safe : feasible s (fixed ++ rest)) :
    total fixed Cause.cost + total qs Charge.weight ≤ total (fixed ++ rest) Cause.cost :=
  extension paths prices (covers safe)

theorem tight {s : System} {qs : List Charge} {fixed best : List Cause}
    (paths : ∀ q ∈ qs, certified s q.path ∧ ∀ c ∈ fixed, hits c q.path = false)
    (allowed : Cause → Prop) (prices : ∀ c, allowed c → load qs c ≤ c.cost)
    (safe : feasible s (fixed ++ best)) (admissible : ∀ c ∈ best, allowed c)
    (meet : total (fixed ++ best) Cause.cost = total fixed Cause.cost + total qs Charge.weight) :
    feasible s (fixed ++ best) ∧ (∀ c ∈ best, allowed c) ∧
      ∀ rest, (∀ c ∈ rest, allowed c) → feasible s (fixed ++ rest) →
        total (fixed ++ best) Cause.cost ≤ total (fixed ++ rest) Cause.cost := by
  refine ⟨safe, admissible, ?_⟩
  intro rest ok other
  rw [meet]
  exact required_bound paths (fun c hc => prices c (ok c hc)) other

-- Any still-possible solution is either in an unfinished branch or
-- already known to cost at least the feasible incumbent.
theorem incomplete (spend incumbent floor pending : Nat)
    (globalPrice : floor ≤ spend)
    (frontier : pending ≤ spend ∨ incumbent ≤ spend) :
    max floor (min pending incumbent) ≤ spend := by
  omega

end Protection
