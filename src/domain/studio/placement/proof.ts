import { fail } from "../format";
import { allocation } from "./structure";
import type { PlacementResult } from "./search";

// Generate only checked integers. Labels, model source, workflow content and
// identifiers never enter the prover. This proves the assignment subproblem.
const numeral = (x: number) => {
  if (!Number.isSafeInteger(x)) fail("Use integer prices and potentials.");
  return String(x);
};
const list = (xs: string[]) => "[" + xs.join(",") + "]";
const cell = (j: number, p: number) => "(" + numeral(j) + "," + numeral(p) + ")";

export function placementProof({ graph, offers, structural, certificate }: PlacementResult) {
  const problem = allocation(graph, offers);
  if (!problem || !certificate || !structural) fail("No feasible structural placement.");
  const { proof } = certificate;
  const objective = structural.price * certificate.factor + structural.additions.length;
  const rows = problem.prices.map((row, i) => "(" + numeral(proof.rows[i]) + "," +
    list(row.flatMap((p, j) => p === null ? [] : [cell(j, p)])) + ")");
  const chosen = proof.column.map((j, i) => cell(j, problem.prices[i][j]!));
  return `import Std

/- Certificate of a minimum-cost distinct-column assignment.
   The matrix, integrality of channel prices and reduction from the model
   are inputs. No claims about physical observability or reliability. -/
set_option maxRecDepth 16000
set_option maxHeartbeats 3000000
namespace Placement

abbrev Entry := Nat × Int
abbrev Row := Int × List Entry

-- Column charges must be nonpositive, including for unused columns.
def charge (prices : List Nat) (i : Nat) : Int :=
  -((prices[i]?.getD 0 : Nat) : Int)

def fees (p : List Nat) (ids : List Nat) : Int := (ids.map (charge p)).sum

def admissible : List Row → List Nat → List Entry → Bool
  | [], _, [] => true
  | r :: rs, ids, x :: xs =>
    r.2.contains x && ids.contains x.1 && admissible rs (ids.erase x.1) xs
  | _, _, _ => false

def dual (p : List Nat) (rs : List Row) : Bool :=
  rs.all fun r => r.2.all fun x => decide (r.1 + charge p x.1 ≤ x.2)

def cost (xs : List Entry) : Int := (xs.map Prod.snd).sum

theorem drop (p : List Nat) (ids : List Nat) (j : Nat) (hj : j ∈ ids) :
    fees p ids = charge p j + fees p (ids.erase j) := by
  induction ids with
  | nil => simp at hj
  | cons i ids ih =>
    by_cases eq : i = j
    · subst i
      simp [fees]
    · have mem : j ∈ ids := by simpa [Ne.symm eq] using hj
      have less := ih mem
      simp [fees, List.erase_cons_tail, eq] at less ⊢
      omega

theorem nonpos (p ids : List Nat) : fees p ids ≤ 0 := by
  induction ids with
  | nil => simp [fees]
  | cons i ids ih =>
    have h : charge p i ≤ 0 := by
      unfold charge
      omega
    simp [fees] at ih ⊢
    omega

theorem lower (p : List Nat) (rs : List Row) (ids : List Nat) (xs : List Entry)
    (hd : dual p rs) (hv : admissible rs ids xs) :
    (rs.map Prod.fst).sum + fees p ids ≤ cost xs := by
  induction rs generalizing xs ids with
  | nil =>
    cases xs with
    | nil => simpa [cost] using nonpos p ids
    | cons _ _ => simp [admissible] at hv
  | cons r rs ih =>
    cases xs with
    | nil => simp [admissible] at hv
    | cons x xs =>
      simp only [admissible, Bool.and_eq_true, List.contains_iff_mem] at hv
      simp only [dual, List.all_cons, Bool.and_eq_true] at hd
      have here := List.all_eq_true.mp hd.1 x hv.1.1
      have used := drop p ids x.1 hv.1.2
      have rest := ih _ _ hd.2 hv.2
      simp [cost] at rest here ⊢
      omega

theorem optimal (p : List Nat) (rs : List Row) (ids : List Nat) (chosen : List Entry)
    (hd : dual p rs) (_hv : admissible rs ids chosen)
    (tight : (rs.map Prod.fst).sum + fees p ids = cost chosen) :
    ∀ xs, admissible rs ids xs → cost chosen ≤ cost xs := by
  intro xs hx
  rw [← tight]
  exact lower p rs ids xs hd hx

-- Encoded cost = price * ${numeral(certificate.factor)} + number of added channels.
def rows : List Row := ${list(rows)}
def ids : List Nat := List.range ${numeral(proof.columns.length)}
def prices : List Nat := ${list(proof.columns.map((p) => numeral(-p)))}
def chosen : List Entry := ${list(chosen)}
def base : Int := ${numeral(certificate.base)}
def objective : Int := ${numeral(objective)}

theorem placement_optimal :
    admissible rows ids chosen ∧ base + cost chosen = objective ∧
    ∀ xs, admissible rows ids xs → objective ≤ base + cost xs := by
  have valid : admissible rows ids chosen := by decide +kernel
  have tight : (rows.map Prod.fst).sum + fees prices ids = cost chosen := by decide +kernel
  have certificate : dual prices rows := by decide +kernel
  have total : base + cost chosen = objective := by decide +kernel
  refine ⟨valid, total, ?_⟩
  intro xs hx
  have h := optimal prices rows ids chosen certificate valid tight xs hx
  omega
end Placement
`;
}
