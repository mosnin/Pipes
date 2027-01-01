import {z} from "zod";
import {sha256Hex} from "@/domain/runs/version";
import {fail} from "../format";
import type {Report} from "./receipt";

const format="fabric1.measurement-proof.v1";
const count=z.string().regex(/^(0|[1-9][0-9]{0,24})$/);
const index=z.number().int().min(0).max(767);
const row=z.array(index.max(511)).min(1).max(512);
const schema=z.strictObject({
  format:z.literal(format),
  source:z.string().regex(/^fs_[a-f0-9]{64}$/),expected:z.string().regex(/^fx_[a-f0-9]{64}$/),
  target:count,passes:count,
  prices:z.array(z.number().int().min(0).max(1e9)).max(512),
  root:index,nodes:z.array(z.array(index).min(1).max(513)).min(1).max(768),
  optimum:z.strictObject({cost:z.number().int().min(0).max(512e9),chosen:row,required:z.array(row).min(1).max(32)}).optional()
});

function ledger(s:Report){
  const p=s.trace?.panel;
  if(!p||(p.status!=="optimal"&&p.status!=="overlap")||!p.circuit)
    fail("Select a smaller conclusive measurement plan first.");
  const base={format,source:s.source,expected:s.expected,target:p.id,passes:s.root.fit.count,...p.circuit};
  if(p.status==="overlap")return {...base,prices:p.common.map(()=>0)};
  const chosen=p.selected.map(v=>p.candidates.findIndex(c=>c.path===v.path&&c.proposed===v.proposed));
  return {...base,prices:p.candidates.map(c=>c.cost),
    optimum:{cost:p.cost,chosen,required:p.evidence.map(e=>e.different)}};
}

/** Only bounded nonnegative integers and fixed-size revision hashes enter
 * generated Lean. Never evaluate user-authored identifiers or source code. */
export function render(input:unknown){
  const error="Choose a smaller, well-formed measurement certificate.";
  if(JSON.stringify(input)?.length>60000)fail(error);
  const parsed=schema.safeParse(input);
  if(!parsed.success)fail(error);
  const s=parsed.data;
  if(s.nodes.length<=s.root)fail(error);
  const num=(n:number)=>String(n);
  function keys(indices:number[]){
    if(new Set(indices).size!==indices.length||indices.some(k=>k>=s.prices.length))fail(error);
    return "["+indices.map(k=>"("+num(k)+", "+num(s.prices[k])+")").join(", ")+"]";
  }
  const sizes:bigint[]=[],depths:number[]=[];
  const circuit=s.nodes.map(([op,...ids],i)=>{
    let data:string;
    if(op===0){
      data=".leaf "+keys(ids);
      sizes.push(1n);depths.push(1);
    }else{
      const [left,right]=ids;
      if(ids.length!==2||left>=i||right>=i||op>2)fail(error);
      data=(op===1?".choice ":".pair ")+"f"+num(left)+" f"+num(right);
      sizes.push(op===1?sizes[left]+sizes[right]:sizes[left]*sizes[right]);
      depths.push(1+Math.max(depths[left],depths[right]));
    }
    if(depths[i]>224||sizes[i]>10n**25n)fail(error);
    return "def f"+num(i)+" : Family := "+data;
  }).join("\n");
  if(String(sizes[s.root])!==s.passes)fail("The passing population changed.");
  let proof=kernel+`
-- Source ${s.source}
-- Study ${s.expected}
-- Target ${s.target}
namespace MeasurementCertificate
open Measurement
set_option maxRecDepth 12000
set_option maxHeartbeats 5000000

${circuit}
def passes := f${s.root}

theorem population : count passes = ${s.passes} := by decide +kernel
`;
  if(!s.optimum)proof+=`
theorem blind (q : Panel) : ¬ separates q passes :=
  impossible passes (by decide +kernel) q
`;
  else{
    const {cost,chosen,required}=s.optimum;
    const sorted=[...required].sort((a,b)=>a.length-b.length);
    let branches=0;
    function tree(rows:number[][],remaining:number):boolean{
      if(++branches>8192)fail("Too many branches for an interactive minimum proof.");
      if(!rows.length)return remaining<=0;
      const [row,...rest]=rows;
      return row.every(i=>tree(rest.filter(r=>!r.includes(i)),remaining-s.prices[i]));
    }
    const cuts=sorted.map(keys);
    const proposal=keys(chosen);
    if(chosen.reduce((sum,i)=>sum+s.prices[i],0)!==cost||!tree(sorted,cost))
      fail("The cost does not match the required readings.");
    proof+=`
def chosen : Panel := ${proposal}
def cuts : List Panel := [
  ${cuts.join(",\n  ")}]

theorem optimal :
    separates chosen passes ∧ bill chosen = ${cost} ∧
    ∀ q, separates q passes → ${cost} ≤ bill q :=
  minimum passes chosen ${cost} cuts (by decide +kernel) (by decide +kernel)
    (by decide +kernel) (by decide +kernel)
`;
  }
  return proof+"\nend MeasurementCertificate\n";
}

export function measurementProof(s:Report){return render(ledger(s));}

export async function measurementSummary(s:Report,include:boolean){
  const data=ledger(s);
  const lean=render(data);
  return {format,claim:"optimum" in data?"minimum_price":"indistinguishable",passes:data.passes,target:data.target,
    nodes:data.nodes.length,source_sha256:await sha256Hex(lean),bytes:new TextEncoder().encode(lean).length,
    ...(include?{ledger:data}:{})};
}

// Mirrored in kernels/structure/Measurement.lean. A unit test compares the full preamble.
const kernel=`import Std

/-!
# Distinguishing a target from a family of passing starts

A leaf lists the channels whose closed ranges are disjoint from the target.
Its keys pair each channel number with the cost of using it. A choice is a
disjoint union of starts. A pair is the Cartesian product of two compatible
families. The simulated families and interval comparisons are inputs.
-/

namespace Measurement

abbrev Key := Nat × Nat
abbrev Panel := List Key
inductive Family where
  | leaf (different : Panel)
  | choice (left right : Family)
  | pair (left right : Family)

def count : Family → Nat
  | .leaf _ => 1
  | .choice a b => count a + count b
  | .pair a b => count a * count b

/-- At least one complete passing start could give the same readings. -/
def possible (read : Key → Bool) : Family → Prop
  | .leaf xs => ∀ x ∈ xs, read x = false
  | .choice a b => possible read a ∨ possible read b
  | .pair a b => possible read a ∧ possible read b

/-- A product is separated precisely when one entire factor is separated. -/
def covers (read : Key → Bool) : Family → Bool
  | .leaf xs => xs.any read
  | .choice a b => covers read a && covers read b
  | .pair a b => covers read a || covers read b

theorem exactCover (r : Key → Bool) (g : Family) :
    covers r g = true ↔ ¬ possible r g := by
  induction g with
  | leaf xs => simp [covers, possible]
  | choice a b ha hb => simp [covers, possible, ha, hb]
  | pair a b ha hb =>
    rw [covers, possible, Bool.or_eq_true, ha, hb]
    by_cases hit : possible r a <;> simp [hit]

theorem weaker (g : Family) (p q : Key → Bool) (h : ∀ x, p x = true → q x = true)
    (e : covers p g = true) : covers q g = true := by
  induction g with
  | leaf xs =>
    simp only [covers, List.any_eq_true] at e ⊢
    obtain ⟨x, hx, hp⟩ := e
    exact ⟨x, hx, h x hp⟩
  | choice a b ha hb =>
    simp only [covers, Bool.and_eq_true] at e ⊢
    exact ⟨ha e.1, hb e.2⟩
  | pair a b ha hb =>
    simp only [covers, Bool.or_eq_true] at e ⊢
    exact Or.imp ha hb e

def separates (p : Panel) (g : Family) := ¬ possible p.contains g

theorem impossible (g : Family) (e : covers (fun _ => true) g = false)
    (p : Panel) : ¬ separates p g := by
  intro hp
  have h := weaker g p.contains (fun _ => true) (fun _ _ => rfl)
    ((exactCover p.contains g).mpr hp)
  simp [e] at h

def required (g : Family) (xs : List Panel) : Bool :=
  xs.all (fun row => !covers (fun j => !row.contains j) g)

def meets (p : Panel) (xs : List Panel) :=
  ∀ row ∈ xs, ∃ j ∈ row, j ∈ p

theorem necessary (g : Family) (p : Panel) (xs : List Panel)
    (need : required g xs = true) (hp : separates p g) : meets p xs := by
  intro row hrow
  have blocked := List.all_eq_true.mp need row hrow
  apply Classical.byContradiction
  intro no
  have sub : ∀ j, p.contains j = true → (!row.contains j) = true := by
    intro j hj
    have miss : j ∉ row := fun mem => no ⟨j, mem, List.contains_iff_mem.mp hj⟩
    simp [miss]
  have h := weaker g _ _ sub ((exactCover p.contains g).mpr hp)
  rw [h] at blocked
  contradiction

def bill : Panel → Nat
  | [] => 0
  | j :: rest => j.2 + bill rest

theorem deduct (p : Panel) (x : Key) (mem : x ∈ p) :
    bill (p.erase x) + x.2 = bill p := by
  induction p with
  | nil => simp at mem
  | cons y ys ih =>
    by_cases same : y = x
    · subst y
      simp [bill, Nat.add_comm]
    · have ne : x ≠ y := Ne.symm same
      have tail : x ∈ ys := (List.mem_cons.mp mem).resolve_left ne
      simp [same, bill, Nat.add_assoc, ih tail]

/-- Each branch pays for a channel from one necessary row. Rows already
covered by it disappear before the next payment. Fuel exhaustion fails. -/
def lower : Nat → Nat → List Panel → Bool
  | 0, bound, _ => bound == 0
  | _ + 1, bound, [] => bound == 0
  | fuel + 1, bound, row :: rows =>
    row.all (fun j => lower fuel (bound - j.2) (rows.filter fun r => !r.contains j))

theorem enough (fuel bound : Nat) (xs : List Panel) (p : Panel)
    (ok : lower fuel bound xs = true) (hp : meets p xs) : bound ≤ bill p := by
  induction fuel generalizing bound xs p with
  | zero =>
    simp [lower] at ok
    simp [ok]
  | succ fuel ih =>
    cases xs with
    | nil =>
      simp [lower] at ok
      simp [ok]
    | cons row rows =>
      obtain ⟨x, hx, mem⟩ := hp row (by simp)
      have step := List.all_eq_true.mp ok x hx
      have next : meets (p.erase x) (rows.filter fun r => !r.contains x) := by
        intro r hr
        obtain ⟨inside, outside⟩ := List.mem_filter.mp hr
        obtain ⟨y, hy, py⟩ := hp r (List.mem_cons_of_mem _ inside)
        have diff : y ≠ x := by
          rintro rfl
          simp [hy] at outside
        exact ⟨y, hy, (List.mem_erase_of_ne diff).mpr py⟩
      have recStep := ih _ _ _ step next
      have cost := deduct p x mem
      omega

theorem minimum (g : Family) (p : Panel) (cost : Nat) (xs : List Panel)
    (win : covers p.contains g = true) (paid : bill p = cost)
    (need : required g xs = true) (bound : lower xs.length cost xs = true) :
    separates p g ∧ bill p = cost ∧ ∀ q, separates q g → cost ≤ bill q := by
  refine ⟨(exactCover p.contains g).mp win, paid, ?_⟩
  intro q hq
  exact enough _ _ xs q bound (necessary g q xs need hq)

end Measurement
`;
