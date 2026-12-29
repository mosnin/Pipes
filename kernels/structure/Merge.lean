/-!
# Observational compatibility of system versions

The law specializes the three observation obligations in Sousa, Dillig
and Lahiri (2018), §4. A finite product can supply a closed set of
reachable states and check the observations on that set. Word proofs do
not assume a bound on the number of events. An incomplete traversal is
not a closure certificate. This file does not verify model compilation,
numerical simulation, the TypeScript implementation or the chosen
observations' sufficiency for a particular application.
-/

namespace Merge

def compatible {A : Type} (o l r m : A) : Prop :=
  (l ≠ o → m = l) ∧ (r ≠ o → m = r) ∧ (l = o → r = o → m = o)

theorem unique {A : Type} [DecidableEq A] {o l r m n : A}
    (hm : compatible o l r m) (hn : compatible o l r n) : m = n := by
  by_cases h : l = o
  · by_cases k : r = o
    · exact (hm.2.2 h k).trans (hn.2.2 h k).symm
    · exact (hm.2.1 k).trans (hn.2.1 k).symm
  · exact (hm.1 h).trans (hn.1 h).symm

theorem no_solution {A : Type} {o l r : A} (hl : l ≠ o) (hr : r ≠ o)
    (hne : l ≠ r) : ¬ ∃ m, compatible o l r m := by
  intro h
  obtain ⟨_, ok⟩ := h
  exact hne ((ok.1 hl).symm.trans (ok.2.1 hr))

def required (o l r : Bool) : Bool := if l = o then r else l

theorem satisfies (o l r : Bool) : compatible o l r (required o l r) := by
  unfold compatible required
  cases o <;> cases l <;> cases r <;> decide

theorem bit (o l r m : Bool) : compatible o l r m ↔ m = required o l r := by
  constructor
  · intro h
    exact unique h (satisfies o l r)
  · intro h
    rw [h]
    exact satisfies o l r

-- The product state can include the previous external move. The sink
-- represents a machine that rejected an earlier event.
variable {S E : Type}

def run (step : S → E → S) (s : S) : List E → S
  | [] => s
  | e :: tail => run step (step s e) tail

theorem append_run (step : S → E → S) (headWord suffix : List E) (s : S) :
    run step s (headWord ++ suffix) = run step (run step s headWord) suffix := by
  induction headWord generalizing s with
  | nil => rfl
  | cons e tail ih => exact ih (step s e)

theorem same_futures (step : S → E → S) (s : S) {p q : List E}
    (eq : run step s p = run step s q) (tail : List E) :
    run step s (p ++ tail) = run step s (q ++ tail) := by
  rw [append_run, append_run step q, eq]

theorem absorbing (step : S → E → S) (sink : S)
    (blocked : ∀ e, step sink e = sink) (word : List E) :
    run step sink word = sink := by
  induction word with
  | nil => rfl
  | cons a tail ih =>
    change run step (step sink a) tail = sink
    rw [blocked a]
    exact ih

def certificate (step : S → E → S) (start : S) (valid : S → Prop) (seen : S → Prop) : Prop :=
  seen start ∧ (∀ s, seen s → ∀ e, seen (step s e)) ∧ (∀ s, seen s → valid s)

theorem closed_run {step : S → E → S} {seen : S → Prop}
    (next : ∀ s, seen s → ∀ e, seen (step s e))
    (word : List E) {s : S} (h : seen s) : seen (run step s word) := by
  induction word generalizing s with
  | nil => exact h
  | cons e tail ih => exact ih (next s h e)

theorem closure_iff (step : S → E → S) (start : S) (valid : S → Prop) :
    (∃ seen, certificate step start valid seen) ↔
    ∀ word, valid (run step start word) := by
  constructor
  · rintro ⟨seen, initial, next, ok⟩ word
    exact ok _ (closed_run next word initial)
  · intro h
    refine ⟨fun s => ∃ word, run step start word = s, ⟨[], rfl⟩, ?_, ?_⟩
    · rintro _ ⟨w, rfl⟩ e
      exact ⟨w ++ [e], append_run step w [e] start⟩
    · rintro _ ⟨w, rfl⟩
      exact h w

theorem witness {step : S → E → S} {start : S} {valid : S → Prop}
    (word : List E) (h : ¬ valid (run step start word)) :
    ¬ ∃ seen, certificate step start valid seen :=
  fun proof => h ((closure_iff step start valid).mp proof word)

end Merge
