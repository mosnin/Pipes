/-!
# Identification with unreliable stations

An identifier is an outcome of one whole station. Grouping several
readings at one station keeps them from creating extra redundancy.
A common report that fits both candidates can separate them at a station
only if it is missing there or at least one candidate is contradicted.

The interval calculation, experiment simulator, fees, authentication and
subset search are outside these propositions.
-/

namespace Diagnosis

-- One item per station. When both candidates fit the reported value at a
-- present station their permitted reading sets cannot be disjoint there.
structure Site where
  different : Bool
  absent : Bool
  missesA : Bool
  missesB : Bool
  sound : different = true →
    absent = true ∨ missesA = true ∨ missesB = true

def tally (f : Site → Bool) : List Site → Nat
  | [] => 0
  | s :: ss => (f s).toNat + tally f ss

theorem site_bound (s : Site) :
    s.different.toNat ≤ s.absent.toNat + s.missesA.toNat + s.missesB.toNat := by
  rcases s with ⟨d, e, a, b, h⟩
  cases d with
  | false => exact Nat.zero_le _
  | true =>
    change 1 ≤ e.toNat + a.toNat + b.toNat
    cases h rfl with
    | inl q =>
      subst e
      exact Nat.le_trans (Nat.le_add_right _ _) (Nat.le_add_right _ _)
    | inr q =>
      cases q with
      | inl r =>
        subst a
        exact Nat.le_trans (Nat.le_add_left _ _) (Nat.le_add_right _ _)
      | inr r =>
        subst b
        exact Nat.le_add_left _ _

private theorem regroup (a b c d : Nat) :
    (a + b) + (c + d) = (a + c) + (b + d) := by
  rw [Nat.add_assoc, Nat.add_assoc, Nat.add_left_comm b c d]

theorem sum_bound (sites : List Site) :
    tally Site.different sites ≤
      tally Site.absent sites + tally Site.missesA sites + tally Site.missesB sites := by
  induction sites with
  | nil => exact Nat.le_refl _
  | cons s rest ih =>
    have bound := Nat.add_le_add (site_bound s) ih
    rw [regroup, regroup s.absent.toNat s.missesA.toNat] at bound
    exact bound

theorem incompatible (sites : List Site) {missing faults : Nat}
    (h : missing + faults + faults < tally Site.different sites)
    (drop : tally Site.absent sites ≤ missing)
    (a : tally Site.missesA sites ≤ faults)
    (b : tally Site.missesB sites ≤ faults) : False := by
  exact Nat.not_le_of_lt h (Nat.le_trans (sum_bound sites)
    (Nat.add_le_add (Nat.add_le_add drop a) b))

-- Applies also when readings are exact rationals. Transitivity and the
-- incompatibility of strict and reversed weak order are the only laws used.
theorem common_band {α : Type} [LE α] [LT α]
    (chain : ∀ {a b c : α}, a ≤ b → b ≤ c → a ≤ c)
    (disjoint : ∀ {a b : α}, a ≤ b → b < a → False)
    {loA loB hiA hiB x : α}
    (low : loA ≤ x) (high : x ≤ hiA)
    (otherLow : loB ≤ x) (otherHigh : x ≤ hiB) :
    ¬ (hiA < loB ∨ hiB < loA) := by
  intro contra
  cases contra with
  | inl h => exact disjoint (chain otherLow high) h
  | inr h => exact disjoint (chain low otherHigh) h

-- When different sites are few enough, split them into silences, reports
-- matching A, and reports matching B. Common sites need no budget.
private theorem two {n x y : Nat} (h : n ≤ x + y) :
    ∃ a b, a ≤ x ∧ b ≤ y ∧ a + b = n := by
  induction y generalizing n with
  | zero => exact ⟨n, 0, h, Nat.le_refl _, rfl⟩
  | succ y ih =>
    cases n with
    | zero => exact ⟨0, 0, Nat.zero_le _, Nat.zero_le _, rfl⟩
    | succ n =>
      obtain ⟨a,b,ha,hb,eq⟩ := ih (Nat.le_of_succ_le_succ h)
      exact ⟨a, b+1, ha, Nat.succ_le_succ hb, congrArg Nat.succ eq⟩

theorem split_count {n missing faults : Nat}
    (h : n ≤ missing + faults + faults) :
    ∃ e a b, e ≤ missing ∧ a ≤ faults ∧ b ≤ faults ∧ e + a + b = n := by
  obtain ⟨u,b,hu,hb,done⟩ := two h
  obtain ⟨e,a,he,ha,first⟩ := two hu
  exact ⟨e,a,b,he,ha,hb,(congrArg (· + b) first).trans done⟩

def distance : List Bool → Nat
  | [] => 0
  | v :: vs => v.toNat + distance vs

private def both : Site :=
  ⟨false,false,false,false, fun h => Bool.noConfusion h⟩
private def missingSite : Site := ⟨true,true,false,false,fun _ => .inl rfl⟩
private def forA : Site := ⟨true,false,false,true,fun _ => .inr (.inr rfl)⟩
private def forB : Site := ⟨true,false,true,false,fun _ => .inr (.inl rfl)⟩

-- A witness in exactly the caller's station order. One common outcome at
-- each nonseparating station and one outcome for each side at every other
-- station must be realizable independently for this assignment to apply.
theorem witness (ds : List Bool) {e a b : Nat}
    (h : e + a + b = distance ds) :
    ∃ sites : List Site, sites.map Site.different = ds ∧
      tally Site.absent sites = e ∧ tally Site.missesA sites = a ∧
      tally Site.missesB sites = b := by
  induction ds generalizing e a b with
  | nil =>
    have z : e + a + b = 0 := h
    obtain ⟨p,q⟩ := Nat.eq_zero_of_add_eq_zero z
    obtain ⟨u,v⟩ := Nat.eq_zero_of_add_eq_zero p
    exact ⟨[], rfl, u.symm, v.symm, q.symm⟩
  | cons d ds ih =>
    cases d with
    | false =>
      change e+a+b = 0+distance ds at h
      rw [Nat.zero_add] at h
      obtain ⟨ss, m, u, v, w⟩ := ih h
      exact ⟨both::ss, congrArg (List.cons false) m,
        (Nat.zero_add _).trans u, (Nat.zero_add _).trans v, (Nat.zero_add _).trans w⟩
    | true =>
      change e+a+b = 1+distance ds at h
      rw [Nat.one_add] at h
      cases e with
      | succ e =>
        rw [Nat.succ_add, Nat.succ_add] at h
        obtain ⟨ss, m, u, v, w⟩ := @ih e a b (Nat.succ.inj h)
        exact ⟨missingSite::ss, congrArg (List.cons true) m,
          (Nat.one_add _).trans (congrArg Nat.succ u),
          (Nat.zero_add _).trans v, (Nat.zero_add _).trans w⟩
      | zero =>
        cases a with
        | succ a =>
          rw [Nat.zero_add, Nat.succ_add] at h
          have rem : 0+a+b = distance ds := by rw [Nat.zero_add]; exact Nat.succ.inj h
          obtain ⟨ss, m, u, v, w⟩ := ih rem
          exact ⟨forB::ss, congrArg (List.cons true) m,
            (Nat.zero_add _).trans u, (Nat.one_add _).trans (congrArg Nat.succ v),
            (Nat.zero_add _).trans w⟩
        | zero =>
          cases b with
          | zero => exact False.elim (Nat.noConfusion h)
          | succ b =>
            obtain ⟨ss, m, u, v, w⟩ := @ih 0 0 b (Nat.succ.inj h)
            exact ⟨forA::ss, congrArg (List.cons true) m,
              (Nat.zero_add _).trans u, (Nat.zero_add _).trans v,
              (Nat.one_add _).trans (congrArg Nat.succ w)⟩

theorem count_distance (sites : List Site) :
    distance (sites.map Site.different) = tally Site.different sites := by
  induction sites with
  | nil => rfl
  | cons s _ ih => exact congrArg (s.different.toNat + ·) ih

theorem ambiguity_iff (ds : List Bool) (missing faults : Nat) :
    (∃ ss : List Site, ss.map Site.different = ds ∧
      tally Site.absent ss ≤ missing ∧ tally Site.missesA ss ≤ faults ∧
      tally Site.missesB ss ≤ faults) ↔ distance ds ≤ missing + faults + faults := by
  constructor
  · rintro ⟨ss,rfl,p,q,r⟩
    rw [count_distance]
    exact Nat.le_trans (sum_bound ss) (Nat.add_le_add (Nat.add_le_add p q) r)
  · intro h
    obtain ⟨e,a,b,p,q,r,v⟩ := split_count h
    obtain ⟨ss,m,u,w,z⟩ := witness ds v
    exact ⟨ss,m,u.symm ▸ p,w.symm ▸ q,z.symm ▸ r⟩

theorem cost_match {lo paid : Nat} (permitted : Nat → Prop)
    (bound : ∀ n, permitted n → lo ≤ n)
    (attained : permitted paid) (same : paid ≤ lo) :
    permitted paid ∧ ∀ n, permitted n → paid ≤ n :=
  ⟨attained, fun n feasible => Nat.le_trans same (bound n feasible)⟩

end Diagnosis
