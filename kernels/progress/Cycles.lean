import Std

/-!
Ordered visits reduce a conjunction of Büchi conditions to one repeatedly
completed round. This proof concerns local event traces. On a finite run
the final observation must satisfy all conditions. Interleaving siblings
can freeze a subsystem forever, which is why Fabric1 also rechecks all
individual recurrences over the global run after composition.
-/
namespace Fabric1.Cycles

noncomputable section
open Classical

def allAt (n : Nat) (hit : Nat → Prop) := ∀ i, i < n → hit i

def observe (n old : Nat) (terminal : Prop) (hit : Nat → Prop) : Nat :=
  if allAt n hit then n else if terminal then 0 else
  let due := if old = n then 0 else old
  if hit due then due + 1 else due

variable {n q r : Nat} {h : Nat → Prop}

theorem ends (positive : 0 < n) : observe n q True h = n ↔ allAt n h := by
  by_cases served : allAt n h
  · simp [observe, served]
  · simp [observe, served] <;> omega

theorem bounded (valid : q ≤ n) (done : Prop) : observe n q done h ≤ n := by
  unfold observe
  split
  · exact Nat.le_refl _
  split
  · exact Nat.zero_le _
  dsimp
  by_cases last : q = n
  · simp only [last, ite_true]
    split
    · by_cases pos : 0 < n
      · omega
      · have miss : allAt n h := by intro i lt; omega
        contradiction
    · omega
  · simp only [last, ite_false]
    split <;> omega

theorem missed (before : q = n ∨ q ≤ r) (idx : r < n) (miss : ¬ h r) :
    observe n q False h ≤ r := by
  have absent : ¬ allAt n h := fun every => miss (every r idx)
  simp only [observe, absent, ite_false]
  let d := if q = n then 0 else q
  have upper : d ≤ r := by unfold d; split <;> omega
  change (if h d then d + 1 else d) ≤ r
  split
  · rename_i yes
    have different : d ≠ r := by
      intro same
      rw [same] at yes
      exact miss yes
    omega
  · exact upper

theorem advances (cur : q < n) : q ≤ observe n q False h := by
  simp only [observe, ite_false, Nat.ne_of_lt cur]
  repeat first | omega | split

theorem passes (cur : q < n) (old : r ≤ q) (hit : h r) :
    r < observe n q False h := by
  by_cases same : r = q
  · subst r
    simp only [observe, ite_false, Nat.ne_of_lt cur, hit, ite_true]
    repeat first | omega | split
  · have := advances (h:=h) cur
    omega

variable {turn : Nat → Nat} {atEvent : Nat → Nat → Prop}

structure Local (n : Nat) (atEvent : Nat → Nat → Prop) (turn : Nat → Nat) : Prop where
  valid : ∀ t, turn t ≤ n
  step : ∀ t, turn (t+1) = observe n (turn t) False (atEvent (t+1))

def Rounds (n : Nat) (turn : Nat → Nat) := ∀ t, ∃ u, t ≤ u ∧ turn u = n
def Service (n : Nat) (atEvent : Nat → Nat → Prop) :=
  ∀ r, r < n → ∀ t, ∃ u, t ≤ u ∧ atEvent u r

theorem delivers (trace : Local n atEvent turn) (cycles : Rounds n turn) :
    Service n atEvent := by
  intro i idx t
  obtain ⟨s, ge, pulse⟩ := cycles t
  apply Classical.byContradiction
  intro starving
  have miss : ∀ u, s < u → ¬ atEvent u i :=
    fun u after yes => starving ⟨u, by omega, yes⟩
  have limited : ∀ d, turn (s + d + 1) ≤ i := by
    intro d
    induction d with
    | zero =>
      rw [trace.step]
      exact missed (.inl pulse) idx (miss _ (by omega))
    | succ d ih =>
      rw [trace.step]
      exact missed (.inr ih) idx (miss _ (by omega))
  obtain ⟨u, later, equal⟩ := cycles (s+1)
  have upper := limited (u-s-1)
  rw [show s + (u-s-1) + 1 = u by omega] at upper
  omega

theorem completes (trace : Local n atEvent turn) (live : Service n atEvent) :
    Rounds n turn := by
  intro t
  apply Classical.byContradiction
  intro never
  have small : ∀ v, t ≤ v → turn v < n := by
    intro v lower
    have := trace.valid v
    have different : turn v ≠ n := fun eq => never ⟨v,lower,eq⟩
    omega
  have mono : ∀ a b, t ≤ a → a ≤ b → turn a ≤ turn b := by
    intro a b start gap
    induction gap with
    | refl => exact Nat.le_refl _
    | step lower ih =>
      rw [trace.step]
      exact Nat.le_trans ih (advances (small _ (Nat.le_trans start lower)))
  have eventual : ∀ i, i ≤ n → ∃ u, t ≤ u ∧ i ≤ turn u := by
    intro i
    induction i with
    | zero => exact fun _ => ⟨t,Nat.le_refl _,Nat.zero_le _⟩
    | succ i ih =>
      intro idx
      obtain ⟨a,start,old⟩ := ih (by omega)
      obtain ⟨b,after,visit⟩ := live i idx (a+1)
      cases b with
      | zero => omega
      | succ b =>
        refine ⟨b+1, by omega, ?_⟩
        rw [trace.step]
        exact passes (small b (by omega)) (Nat.le_trans old (mono a b start (by omega))) visit
  obtain ⟨u,after,big⟩ := eventual n (Nat.le_refl _)
  exact Nat.not_lt_of_ge big (small u after)

theorem equivalent (trace : Local n atEvent turn) :
    Rounds n turn ↔ Service n atEvent :=
  ⟨delivers trace, completes trace⟩

/- Sibling moves can insert arbitrary gaps. Apply the local theorem
   only when there are unboundedly many local observations. -/
theorem interleaved {world : Nat → Nat → Prop} {time : Nat → Nat}
    (trace : Local n (fun i => world (time i)) turn)
    (unbounded : ∀ i, i ≤ time i) (done : Rounds n turn) :
    Service n world := by
  intro i lt t
  obtain ⟨u, later, visit⟩ := delivers trace done i lt t
  exact ⟨time u, Nat.le_trans later (unbounded u), visit⟩

/- A child may instead take only finitely many steps. Even a completed
   round can freeze. Its individual predicates must all remain true. -/
theorem frozen {t : Nat} (fixed : ∀ u, t ≤ u → atEvent u = atEvent t) :
    Service n atEvent ↔ allAt n (atEvent t) := by
  constructor
  · intro all i lt
    obtain ⟨u, later, visit⟩ := all i lt t
    rw [fixed u later] at visit
    exact visit
  · intro together i lt v
    refine ⟨v+t, by omega, ?_⟩
    rw [fixed (v+t) (by omega)]
    exact together i lt

theorem frozenPulse :
    Rounds 2 (fun _ => 2) ∧ ¬ Service 2 (fun _ i => i = 1) := by
  constructor
  · intro t
    exact ⟨t, Nat.le_refl _, rfl⟩
  · intro all
    obtain ⟨_, _, visit⟩ := all 0 (by omega) 0
    exact Nat.zero_ne_one visit

/- If each visit to a shared hub uses the same nonempty grant set,
   there exists a legal schedule serving only one beneficiary. -/
theorem repeatsOne (more : 2 ≤ n) (grant : Nat → Prop)
    (enabled : ∃ i, i < n ∧ grant i) :
    ∃ choose : Nat → Nat, (∀ t, choose t < n ∧ grant (choose t)) ∧
      ¬ Service n (fun t i => choose t = i) := by
  obtain ⟨a, lt, valid⟩ := enabled
  refine ⟨fun _ => a, fun _ => ⟨lt,valid⟩, ?_⟩
  intro everyone
  obtain ⟨_,_,zero⟩ := everyone 0 (by omega) 0
  obtain ⟨_,_,one⟩ := everyone 1 (by omega) 0
  exact Nat.zero_ne_one (zero.symm.trans one)

end
end Fabric1.Cycles
