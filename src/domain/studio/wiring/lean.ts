import {fail} from "../format";
import type {Proof} from "./record";
import {explain} from "./explain";

const kernel=`import Std
/-!
# Closed findings about finite wiring

No assumptions about simulation, graph compilation, tests, or measurements.
A source outside 'share' can be used once among the selected targets. A block
of selected inputs with a small exclusive neighborhood has no assignment.
If every alternate edge must displace an owner below it in a strict order,
then locking the stated inputs forces the original legal assignment.
-/
namespace Wiring
variable {I O : Type} (allow : I → O → Prop) (share : O → Prop)

structure Legal (f : I → O) : Prop where
  allowed : ∀ i, allow i (f i)
  single : ∀ i j, f i = f j → ¬share (f i) → i = j

theorem shortage (inputs : List I) (outputs : List O)
    (distinct : inputs.Nodup)
    (locality : ∀ i ∈ inputs, ∀ j, allow i j → j ∈ outputs)
    (single : ∀ j ∈ outputs, ¬share j)
    (short : outputs.length < inputs.length) :
    ¬∃ f, Legal allow share f := by
  rintro ⟨f, h⟩
  have inc : inputs.map f ⊆ outputs := by
    intro j hj
    obtain ⟨i, hi, rfl⟩ := List.mem_map.mp hj
    exact locality i hi _ (h.allowed i)
  have unique : (inputs.map f).Nodup := by
    apply List.pairwise_map.mpr
    refine List.Pairwise.imp_of_mem ?_ distinct
    intro i k hi _ ne same
    exact ne (h.single i k same (single _ (locality i hi _ (h.allowed i))))
  have bound := unique.length_le_of_subset inc
  rw [List.length_map] at bound
  omega

/-- If an alternate assignment changes an input, its new source
must displace an unlocked owner with a smaller elimination rank. -/
theorem forced (f g : I → O) (fixed : I → Prop) (rank : I → Nat)
    (alternatives : ∀ i, ¬fixed i → ∀ out, allow i out → out ≠ f i →
      ∃ k, f k = out ∧ ¬share out ∧ (fixed k ∨ rank k < rank i))
    (legal : Legal allow share g)
    (locks : ∀ i, fixed i → g i = f i) : g = f := by
  have same : ∀ n i, rank i = n → g i = f i := by
    intro n
    induction n using Nat.strongRecOn with
    | ind n ih =>
      intro i hi
      by_cases match_i : g i = f i
      · exact match_i
      have open_i : ¬fixed i := fun hold => match_i (locks i hold)
      obtain ⟨k, source, once, smaller⟩ :=
        alternatives i open_i (g i) (legal.allowed i) match_i
      have old : g k = f k := by
        rcases smaller with hold | earlier
        · exact locks k hold
        · exact ih (rank k) (by omega) k rfl
      have eq := legal.single i k (old.trans source).symm once
      exact eq.symm ▸ old
  exact funext (fun i => same (rank i) i rfl)

/-- A family of locks rules out a rival exactly when it meets the
set of differing connections. No claim about untested performance. -/
theorem distinguishes (f g : I → O) (locks : I → Prop) :
    (¬∀ i, locks i → g i = f i) ↔ ∃ i, locks i ∧ g i ≠ f i := by
  classical
  simp

end Wiring
`;

// Interpolate only small checked integers. Never put user-controlled
// identifiers, file names, descriptions, input expressions or URLs in Lean.
function nat(i:number){
  if(!Number.isSafeInteger(i)||i<0||i>12)fail("Unexpected proof index.");
  return String(i);
}
function digits(values:number[]){return "["+values.map(nat).join(",")+"]";}

/** Supply a topological elimination order to the Lean kernel. An
 * unlocked input can move only if it displaces another unlocked owner.
 * After pinning the selected rows no cycle or free alternative remains. */
function priorities(rows:number[][],assignment:number[],broadcast:number[],locks:number[]){
  const heights:number[]=rows.map((_,i)=>locks.includes(i)?0:-1);
  for(let level=1;level<=rows.length;level++){
    for(const [i,choices] of rows.entries()){
      if(heights[i]>=0)continue;
      const ok=choices.every(s=>{
        if(assignment[i]===s)return true;
        const owner=assignment.indexOf(s);
        return owner>=0&&!broadcast.includes(s)&&heights[owner]>=0&&heights[owner]<level;
      });
      if(ok)heights[i]=level;
    }
  }
  if(heights.includes(-1))fail("The locks do not force a complete assignment.");
  return heights;
}

export function wiringProof(p:Proof,rank?:number){
  const rows=p.constraints.map(row=>row.flatMap((v,j)=>v===null?[j]:[]));
  const shared=p.request.broadcast;
  const m=nat(p.targets.length),n=nat(p.sources.length);
  if(!p.targets.length||!p.sources.length||rows.length!==p.targets.length)
    fail("Check the finite wiring table.");
  const top=kernel+`
namespace Receipt
open Wiring
-- Rows and sources follow the order of the request, numbered from zero.
-- The table includes existing locks and exclusions.
abbrev Row := Fin ${m}
abbrev Source := Fin ${n}
def choices : List (List Nat) := [${rows.map(digits).join(",")}]
def shared : List Nat := ${digits(shared)}
abbrev Can (i : Row) (j : Source) := (choices[i.val]?.getD []).contains j.val = true
abbrev Share (j : Source) := shared.contains j.val = true
`;
  if(!p.summary.total){
    const w=p.shortage??fail("Missing shortage witness.");
    return top+`
def affected : List Row := ${digits(w.targets)}
def neighborhood : List Source := ${digits(w.sources)}

theorem impossible : ¬∃ f, Legal Can Share f := by
  apply shortage Can Share affected neighborhood <;> decide +kernel

end Receipt
`;
  }
  const c=p.candidates.find(v=>v.rank===rank)??fail("Choose one tested layout.");
  const locks=explain(p,c.rank).fix.pick;
  const order=priorities(rows,c.assignment,shared,locks);
  if(c.assignment.length!==rows.length||c.assignment.some(j=>j>=p.sources.length))
    fail("Invalid candidate in finite table.");
  return top+`
def assignment : List Nat := ${digits(c.assignment)}
def candidate (i : Row) : Source :=
  ⟨(assignment[i.val]?.getD 0) % ${n}, Nat.mod_lt _ (by decide)⟩
def locks : List Nat := ${digits(locks)}
abbrev Hold (i : Row) := locks.contains i.val = true
def order : List Nat := ${digits(order)}
def height (i : Row) : Nat := order[i.val]?.getD 0

theorem admissible : Legal Can Share candidate := by
  constructor <;> decide +kernel

theorem unique (other : Row → Source) (ok : Legal Can Share other)
    (pins : ∀ i, Hold i → other i = candidate i) :
    other = candidate := by
  apply forced Can Share candidate other Hold height _ ok pins
  decide +kernel

end Receipt
`;
}
