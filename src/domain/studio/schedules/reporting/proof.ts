import { fail } from "../../format";
import type { Game } from "../authority";
import type { ReportingStudy } from "./study";

// Only small checked naturals enter the emitted Lean file. In particular,
// user-supplied stream names and study identifiers never become Lean text.
function nat(x: number) {
  if (!Number.isSafeInteger(x) || x < 0 || x > 23_000_000) fail("Invalid reporting numeral.");
  return String(x);
}
const list = (v: number[]) => "[" + v.map(nat).join(",") + "]";
const code = (s: string) => "-ABCD".indexOf(s);

export function reportingProof(game: Game, report: ReportingStudy) {
  const { table: { terms, turns, control }, result: r } = report;
  const rows = r.rules.map(step => "(" + list([...step.seen].map(code)) + "," + nat(code(step.action)) + ")");
  const depth = r.reason === "observation_conflict" || r.cost !== r.perfect ? "rights.length" : "0";
  const source = [
    "def base := " + nat(game.width),
    "def rights : List Nat := " + list(turns.map(t => Number(control.includes(t)))),
    "def fixed : List Nat := " + list(game.fixed.map(k => k + 1)),
    "def delay := " + nat(terms.delay),
    "def prices : List Nat := " + list(terms.prices),
    "def change := " + nat(terms.change),
    "def loads : List Nat := " + list(terms.capacity?.loads ?? terms.prices.map(() => 0)),
    "def extraLoad := " + nat(terms.capacity?.change ?? 0),
    "def capacity := " + nat(terms.capacity?.limit ?? 0),
    "def budget := " + nat(terms.budget ?? 23_000_000),
    "def changes := " + nat(terms.changes ?? 11),
    "def passes : List Nat := " + list(game.outcomes.map(v => Number(v === "pass")))
  ];
  const introduction = `import Std

/- Fabric1 dispatch with delayed reports. 0 denotes the clock or a
   missing report. Streams are numbered from 1. Only the supplied table
   of passing orders and integer charges are assumed. The theorem does
   not establish plant safety, timing or the source of the table. -/
set_option maxHeartbeats 10000000
set_option maxRecDepth 8192

namespace Fabric1.Reporting

abbrev Policy := List Nat → Nat
structure Row where
  reports : List (List Nat)
  paths : List (List Nat)

def Covers (p : Policy) (rs : List Row) : Prop :=
  ∀ r ∈ rs, r.reports.map p ∈ r.paths

def keep (n : Nat) (rs : List Row) (r : Row) (word : List Nat) : Bool :=
  rs.all fun s =>
    r.reports.take n != s.reports.take n ||
    s.paths.any fun other => other.take n == word.take n

def trim (n : Nat) (rs : List Row) :=
  rs.map fun r => { r with paths := r.paths.filter (keep n rs r) }

/-- A common observation prefix forces a common action prefix for every
    function from report histories to actions, regardless of memory size. -/
theorem keeps (p : Policy) (n : Nat) (rs : List Row) (h : Covers p rs) :
    Covers p (trim n rs) := by
  intro s hs
  obtain ⟨r, hr, rfl⟩ := List.mem_map.mp hs
  refine List.mem_filter.mpr ⟨h r hr, ?_⟩
  apply List.all_eq_true.mpr
  intro u hu
  apply Bool.or_eq_true_iff.mpr
  by_cases eq : r.reports.take n = u.reports.take n
  · right
    refine List.any_eq_true.mpr ⟨_, h u hu, ?_⟩
    simp only [← List.map_take, eq, beq_self_eq_true]
  · left
    simp [eq]

def prune : Nat → List Row → List Row
  | 0, rs => rs
  | n+1, rs => prune n (trim (n+1) rs)

theorem preserved (p : Policy) (k : Nat) (rs : List Row) (h : Covers p rs) :
    Covers p (prune k rs) := by
  induction k generalizing rs with
  | zero => exact h
  | succ k ih => exact ih _ (keeps p (k+1) rs h)

def blocked (n : Nat) (rs : List Row) : Bool :=
  (prune n rs).any fun r => r.paths.isEmpty

theorem noPolicy {n : Nat} {rs : List Row} (test : blocked n rs = true)
    (p : Policy) : ¬ Covers p rs := by
  intro h
  obtain ⟨r, hr, empty⟩ := List.any_eq_true.mp test
  have mem := preserved p n rs h r hr
  have bad : r.paths = [] := by simpa using empty
  simp [bad] at mem

theorem checked {p : Policy} {rs : List Row}
    (test : (rs.all (fun r => r.paths.contains (r.reports.map p))) = true) : Covers p rs := by
  intro r hr
  exact List.contains_iff_mem.mp (List.all_eq_true.mp test r hr)
`;
  const logic = `-- The first variable turn is least significant. Deal each pair of
-- independently enumerated request and response words into free slots.
def deal : List Nat → Nat → Nat → List Nat × List Nat
  | [], _, _ => ([], [])
  | 0 :: rest, i, j =>
    let (xs, ys) := deal rest (i / base) j
    ((i % base + 1) :: xs, 0 :: ys)
  | _ :: rest, i, j =>
    let (xs, ys) := deal rest i (j / base)
    (0 :: xs, (j % base + 1) :: ys)

def serial (word : List Nat) :=
  word.foldr (fun x k => x - 1 + base * k) 0

def switches (word : List Nat) :=
  ((word.zip word.tail).filter fun t => t.1 != t.2).length

def bill (word prices : List Nat) (extra : Nat) : Nat :=
  (word.map fun k => prices[k-1]?.getD 0).sum + extra * switches word

def accepts (under : Nat → Bool) (pair : List Nat × List Nat) :=
  let suffix := pair.1.zipWith (· + ·) pair.2
  let word := fixed ++ suffix
  passes[serial suffix]? == some 1 &&
    switches word ≤ changes &&
    bill word loads extraLoad ≤ capacity &&
    bill word prices change ≤ budget &&
    under (bill word prices change)

def nOutside := (rights.filter (· == 0)).length

def options (i : Nat) :=
  (List.range (base ^ (rights.length - nOutside))).map (deal rights i)

def reports (i : Nat) :=
  let seen := List.replicate (delay+1) 0 ++ (deal rights i 0).1
  (List.range rights.length).map fun t => seen.take (t + 1)

def table (under : Nat → Bool) : List Row :=
  (List.range (base ^ nOutside)).map fun i =>
    ⟨reports i, ((options i).filter (accepts under)).map Prod.snd⟩

def Works (p : Policy) (cap : Nat) := Covers p (table (fun c => c ≤ cap))

theorem relax {p : Policy} {cap : Nat} {under : Nat → Bool}
    (h : Works p cap) (bounds : ∀ n, n ≤ cap → under n = true) :
    Covers p (table under) := by
  intro s hs
  obtain ⟨i, hi, rfl⟩ := List.mem_map.mp hs
  have mem := h _ (List.mem_map_of_mem (f := fun j =>
    (⟨reports j, ((options j).filter (accepts (fun c => c ≤ cap))).map Prod.snd⟩ : Row)) hi)
  obtain ⟨pair, hp, e⟩ := List.mem_map.mp mem
  obtain ⟨ho, ok⟩ := List.mem_filter.mp hp
  refine List.mem_map.mpr ⟨pair, List.mem_filter.mpr ⟨ho, ?_⟩, e⟩
  unfold accepts at ok ⊢
  dsimp only at ok ⊢
  obtain ⟨a, b⟩ := Bool.and_eq_true_iff.mp ok
  exact Bool.and_eq_true_iff.mpr ⟨a, bounds _ (of_decide_eq_true b)⟩
`;
  const claim = r.cost === null ? `
theorem impossible (p : Policy) (n : Nat) : ¬ Works p n := by
  have cut : blocked ${depth} (table (fun _ => true)) = true := by decide +kernel
  intro h
  exact noPolicy cut p (relax h (by intro x hx; rfl))

#print axioms impossible
` : `
def rules : List (List Nat × Nat) := [${rows.join(",")}]
def policy : Policy := fun history => (rules.lookup history).getD 0
def optimum := ${nat(r.cost)}

theorem feasible : Works policy optimum := by
  apply checked
  decide +kernel

theorem minimum (p : Policy) (n : Nat) (h : Works p n) : optimum ≤ n := by
  have cut : blocked ${depth} (table (fun c => c < optimum)) = true := by decide +kernel
  by_cases ok : optimum ≤ n
  · exact ok
  · exact absurd (relax h (under := fun c => c < optimum) (by intro x hx; simp; omega)) (noPolicy cut p)

#print axioms feasible
#print axioms minimum
`;
  return [introduction, source.join("\n"), logic, claim, "end Fabric1.Reporting\n"].join("\n");
}
