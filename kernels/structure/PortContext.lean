import Std

/-!
# Positive port walks through a nested assembly

A wire label is the least number of surrounding boundaries needed
to include both endpoints. Label zero is internal. We relate paths
priced by their maximum label to a search with two layers. A closed
set of reached states can exclude internal paths, any host path, or
all host paths below a witnessed width.

The graph, edge labels and the interpretation of the selected ports
are inputs. Parsing, model equations and the implementation are outside
these claims.
-/
namespace PortContext

abbrev Graph := Nat → Nat → Nat → Prop
def host (level : Nat) : Bool := decide (0 < level)

inductive Walk (e : Graph) (a : Nat) : Nat → Nat → Prop where
  | single {b k} : e a b k → Walk e a b k
  | step {b c j k} : Walk e a b j → e b c k → Walk e a c (max j k)

inductive Search (e : Graph) (a cap : Nat) : Nat → Bool → Prop where
  | first {b k} : e a b k → k ≤ cap → Search e a cap b (host k)
  | step {b c flag k} : Search e a cap b flag → e b c k → k ≤ cap →
      Search e a cap c (flag || host k)

theorem layer (j k : Nat) : host (max j k) = (host j || host k) := by
  by_cases a : j = 0
  · simp [a, host]
  · have h : 0 < max j k := by omega
    have h' : 0 < j := by omega
    simp [host, h, h']

variable {e : Graph} {a b cap peak : Nat} {f : Bool}

theorem lift (p : Walk e a b peak) (le : peak ≤ cap) :
    Search e a cap b (host peak) := by
  induction p with
  | single edge => exact .first edge le
  | step prev edge ih =>
    rw [layer]
    exact .step (ih (by omega)) edge (by omega)

theorem lower (s : Search e a cap b f) :
    ∃ peak, Walk e a b peak ∧ peak ≤ cap ∧ host peak = f := by
  induction s with
  | first edge le => exact ⟨_, .single edge, le, rfl⟩
  | @step b c flag k _ edge le ih =>
    obtain ⟨j, prev, low, eq⟩ := ih
    exact ⟨max j k, .step prev edge, by omega, by rw [layer, eq]⟩

theorem same_relation : Search e a cap b f ↔
    ∃ k, Walk e a b k ∧ k ≤ cap ∧ host k = f := by
  constructor
  · exact lower
  · rintro ⟨_, w, le, rfl⟩
    exact lift w le

-- No reflexive seed. Even aliases of the same quantity need a wire.
theorem no_seed (empty : ∀ v k, ¬ e a v k) : ¬ Search e a cap a f := by
  have none : ∀ v flag, ¬ Search e a cap v flag := by
    intro v flag s
    induction s with
    | first edge _ => exact empty _ _ edge
    | step _ _ _ ih => exact ih
  exact none a f

structure Closed (e : Graph) (a cap : Nat) (seen : Nat → Bool → Prop) : Prop where
  seed : ∀ v k, e a v k → k ≤ cap → seen v (host k)
  next : ∀ u v flag k, seen u flag → e u v k → k ≤ cap → seen v (flag || host k)

variable {seen : Nat → Bool → Prop}
theorem invariant (c : Closed e a cap seen) (s : Search e a cap b f) : seen b f := by
  induction s with
  | first edge le => exact c.seed _ _ edge le
  | step _ edge le ih => exact c.next _ _ _ _ ih edge le

theorem exclude (c : Closed e a cap seen) (miss : ¬ seen b f)
    (p : Walk e a b peak) (same : host peak = f) : cap < peak := by
  by_cases small : peak ≤ cap
  · have reached := invariant c (lift p small)
    rw [same] at reached
    exact (miss reached).elim
  · omega

theorem nearest {k : Nat} (p : Walk e a b (k+1))
    (c : Closed e a k seen) (miss : ¬ seen b true) :
    Search e a (k+1) b true ∧ ∀ n, Search e a n b true → k+1 ≤ n := by
  constructor
  · simpa [host] using lift p (Nat.le_refl _)
  · intro n s
    obtain ⟨_, w, le, flag⟩ := lower s
    exact Nat.le_trans (exclude c miss w flag) le

end PortContext
