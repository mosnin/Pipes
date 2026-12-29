import Std

/-!
# Certificates for directed wire separation

The upper witness is a partition of the actual quantities. The lower
witness is a family of pairwise wire-disjoint directed paths. Each wire
has unit cost, with parallel edges distinguished by their rank. The start
and end sets can each describe all quantities in an installed subsystem.

These results give the bounds for any witnesses satisfying the hypotheses.
They do not verify a parser, the flow algorithm, or a physical model.
-/
namespace WireSeparation

structure Wire where
  rank : Nat
  src : Nat
  dst : Nat
  deriving DecidableEq

def follows : Nat → Nat → List Wire → Prop
  | u, v, [] => u = v
  | u, v, e :: tail => e.src = u ∧ follows e.dst v tail

def crosses (side : Nat → Bool) (e : Wire) : Bool :=
  side e.src && !(side e.dst)

theorem crosses_boundary {side : Nat → Bool} {u v : Nat} {p : List Wire}
    (route : follows u v p) (left : side u = true) (right : side v = false) :
    ∃ e ∈ p, crosses side e = true := by
  induction p generalizing u with
  | nil =>
    simp [follows] at route
    simp [route, right] at left
  | cons e tail ih =>
    obtain ⟨src, rest⟩ := route
    cases h : side e.dst with
    | false =>
      exact ⟨e, List.mem_cons_self, by simp [crosses, src, left, h]⟩
    | true =>
      obtain ⟨w, member, hit⟩ := ih rest h
      exact ⟨w, List.mem_cons_of_mem _ member, hit⟩

def disjoint (a b : List Wire) := ∀ e ∈ a, e ∉ b

theorem packing_bound (paths : List (List Wire)) (cut : List Wire)
    (apart : paths.Pairwise disjoint)
    (hit : ∀ p ∈ paths, ∃ e ∈ p, e ∈ cut) : paths.length ≤ cut.length := by
  induction paths generalizing cut with
  | nil => simp
  | cons head tail ih =>
    obtain ⟨e, used, found⟩ := hit head List.mem_cons_self
    obtain ⟨separate, suffix⟩ := List.pairwise_cons.mp apart
    have rest : tail.length ≤ (cut.erase e).length := by
      apply ih (cut.erase e) suffix
      intro p member
      obtain ⟨f, own, included⟩ := hit p (List.mem_cons_of_mem _ member)
      have ne : f ≠ e := by
        intro same
        subst f
        exact separate p member e used own
      exact ⟨f, own, (List.mem_erase_of_ne ne).mpr included⟩
    have smaller := List.length_erase_of_mem found
    have pos := List.length_pos_of_mem found
    simp only [List.length_cons]
    omega

structure Instance where
  wires : List Wire
  start : Nat → Prop
  finish : Nat → Prop

def route (g : Instance) (path : List Wire) :=
  (∀ e ∈ path, e ∈ g.wires) ∧ ∃ u v, g.start u ∧ g.finish v ∧ follows u v path

def packing (g : Instance) (paths : List (List Wire)) :=
  paths.Pairwise disjoint ∧ ∀ p ∈ paths, route g p

def separates (g : Instance) (cut : List Wire) :=
  ∀ p, route g p → ∃ e ∈ p, e ∈ cut

def valid (g : Instance) (side : Nat → Bool) :=
  (∀ u, g.start u → side u = true) ∧ (∀ v, g.finish v → side v = false)

def boundary (g : Instance) (side : Nat → Bool) := g.wires.filter (crosses side)

theorem separation {g : Instance} {side : Nat → Bool} (ok : valid g side) :
    separates g (boundary g side) := by
  intro p path
  obtain ⟨contained, u, v, start, finish, directed⟩ := path
  obtain ⟨e, member, hit⟩ := crosses_boundary directed (ok.1 u start) (ok.2 v finish)
  exact ⟨e, member, List.mem_filter.mpr ⟨contained e member, hit⟩⟩

theorem weak_duality {g : Instance} {paths : List (List Wire)} {cut : List Wire}
    (pack : packing g paths) (sep : separates g cut) : paths.length ≤ cut.length :=
  packing_bound paths cut pack.1 (fun p hp => sep p (pack.2 p hp))

theorem optimal {g : Instance} {side : Nat → Bool} {paths : List (List Wire)}
    (pack : packing g paths) (ok : valid g side)
    (tight : paths.length = (boundary g side).length) :
    separates g (boundary g side) ∧
    (∀ removal, separates g removal → (boundary g side).length ≤ removal.length) ∧
    (∀ more, packing g more → more.length ≤ paths.length) := by
  have sep := separation ok
  refine ⟨sep, ?_, ?_⟩
  · intro removal other
    exact tight ▸ weak_duality pack other
  · intro more other
    exact tight.symm ▸ weak_duality other sep

/-- Remove the indicated wires while keeping the same start and finish. -/
def outage (g : Instance) (lost : List Wire) : Instance :=
  { g with wires := g.wires.filter (fun e => !(lost.contains e)) }

theorem survives {g : Instance} {p lost : List Wire}
    (before : route g p) (clear : disjoint p lost) : route (outage g lost) p := by
  refine ⟨?_, before.2⟩
  intro e used
  refine List.mem_filter.mpr ⟨before.1 e used, ?_⟩
  simp [clear e used]

/-- The search can start with packed wires. Any failure that lowers
    the capacity must touch at least one of the original packed paths. -/
theorem touches_packing {g : Instance} {paths : List (List Wire)} {lost cut : List Wire}
    (pack : packing g paths) (upper : separates (outage g lost) cut)
    (loss : cut.length < paths.length) : ∃ p ∈ paths, ∃ e ∈ p, e ∈ lost := by
  apply Classical.byContradiction
  intro miss
  have still : packing (outage g lost) paths := by
    refine ⟨pack.1, ?_⟩
    intro p mem
    apply survives (pack.2 p mem)
    intro e used hit
    exact miss ⟨p, mem, e, used, hit⟩
  exact Nat.not_le_of_lt loss (weak_duality still upper)

/-- A second wire failure can remove at most one more path. This uses
    a packing after the first failure, which may use different wires. -/
theorem one_more {g : Instance} {paths : List (List Wire)} {e : Wire} {cut : List Wire}
    (pack : packing g paths) (upper : separates (outage g [e]) cut) :
    paths.length ≤ cut.length + 1 := by
  have sep : separates g (e :: cut) := by
    intro p path
    by_cases hit : e ∈ p
    · exact ⟨e, hit, List.mem_cons_self⟩
    · have clear : disjoint p [e] := by
        intro w used mem
        have eq : w = e := List.mem_singleton.mp mem
        exact hit (eq ▸ used)
      obtain ⟨w, used, found⟩ := upper p (survives path clear)
      exact ⟨w, used, List.mem_cons_of_mem _ found⟩
  exact weak_duality pack sep

theorem pair_loss {g : Instance} {paths : List (List Wire)} {a b : Wire}
    {cut : List Wire} {k : Nat}
    (first : packing (outage g [a]) paths) (preserved : paths.length = k)
    (upper : separates (outage (outage g [a]) [b]) cut) (loss : cut.length < k) :
    cut.length + 1 = k := by
  have bound := one_more first upper
  omega

end WireSeparation
