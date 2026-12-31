import {z} from "zod";
import {sha256Hex} from "@/domain/runs/version";
import {BOUNDS,fail,MAX_QUANTITY} from "../format";
import type {Receipt} from "./record";

// Only checked natural numbers and a fixed-width reference enter Lean.
// Rows are a numeric projection. There are no paths or user labels.
const nat = (max: number) => z.number().int().min(0).max(max);
const table = z.strictObject({
  format: z.literal("fabric1.allowance.bound.v1"),
  expected: z.string().regex(/^fa_[a-f0-9]{64}$/),
  limit: nat(MAX_QUANTITY), maximum: nat(MAX_QUANTITY).nullable(),
  rows: z.array(z.tuple([z.number().int().min(-1).max(BOUNDS.parts), nat(MAX_QUANTITY), nat(1), nat(1)])).min(1).max(BOUNDS.parts+1)
});

export function ledger(receipt: Receipt) {
  if (receipt.result.state==="incomplete") fail("Complete the retained reservations before requesting a proof.");
  return {
    format:"fabric1.allowance.bound.v1", expected:receipt.expected,
    limit:receipt.plan.limit, maximum:receipt.result.maximum,
    rows:receipt.plan.parts.map(p=>[p.parent,p.own,Number(p.exclusive),Number(p.selected)])
  };
}

export function render(input: unknown) {
  const data=table.safeParse(input);
  if (!data.success) return fail("Choose a bounded or blocked allowance ledger.");
  const {rows,expected,limit,maximum}=data.data;
  const children=rows.map(():number[]=>[]);
  const depth=[0];
  for (let i=0;i<rows.length;i++) {
    const parent=rows[i][0];
    if (i===0 ? parent!==-1 : parent<0 || parent>=i) fail("Invalid parent in allowance ledger.");
    if (i) {
      depth[i]=depth[parent]+1;
      if (depth[i]>BOUNDS.depth) fail("The allowance hierarchy is too deep.");
      children[parent].push(i);
    }
  }
  if (!rows.some(r=>r[3])) fail("Missing allowance targets.");
  function group(xs: string[], either:boolean): string {
    if (xs.length===1) return xs[0];
    const n=Math.ceil(xs.length/2);
    return "(."+(either?"either":"both")+" "+group(xs.slice(0,n),either)+" "+group(xs.slice(n),either)+")";
  }
  function project(i:number):string {
    const [,own,exclusive,selected]=rows[i];
    const values:string[]=[];
    if (own) values.push("(.fixed "+own+")");
    if (selected) values.push("(.copy "+i+")");
    if (children[i].length) values.push(group(children[i].map(project),!!exclusive));
    return values.length ? group(values,false) : "(.fixed 0)";
  }
  // Keep the two numeric checks here independent of coefficient merging.
  function value(i:number,x:number):number {
    const [,own,exclusive,selected]=rows[i];
    return own+x*selected+children[i].reduce((acc,j)=>{
      const child=value(j,x);
      return exclusive ? Math.max(acc,child) : acc+child;
    },0);
  }
  if (maximum!==null && value(0,maximum)>limit || value(0,maximum===null ? 0 : maximum+1)<=limit)
    fail("The proposed boundary does not hold for this ledger.");

  const claim=maximum===null ?
    "theorem impossible (x : Nat) : ¬ Covers system "+limit+" x :=\n"+
    "  blocked system "+limit+" (by decide +kernel) x\n\n#print axioms impossible" :
    "theorem tight (x : Nat) : Covers system "+limit+" x ↔ x ≤ "+maximum+" :=\n"+
    "  cutoff system "+limit+" "+maximum+" (by decide +kernel) (by decide +kernel) x\n\n#print axioms tight";
  return kernel+"\nnamespace Fabric1.Allowance\n\n-- "+expected+
    "\nset_option maxRecDepth 12000\nset_option maxHeartbeats 5000000\n\n"+
    "def system : Load :=\n  "+project(0)+"\n\n"+claim+"\n\nend Fabric1.Allowance\n";
}

export async function proofSummary(receipt:Receipt,include:boolean) {
  const data=ledger(receipt);
  if(include && JSON.stringify(data).length>14_000)fail("Use the exported report for a ledger over 14,000 characters.");
  const source=render(data);
  return {format:data.format,claim:data.maximum===null?"impossible":"tight",
    instances:data.rows.length,source_sha256:await sha256Hex(source),
    bytes:new TextEncoder().encode(source).length,...(include?{ledger:data}:{})};
}

const kernel=`import Std

/-!
# Uniform resource bounds for a family of installed subsystems

Use a different natural-valued charge for each selected installation.
The environment adds concurrent charges and takes a maximum for mutually
exclusive children. A parent's own demand stays outside the maximum.
These statements assume the projected tree and overlap rules are accurate.
-/
namespace Fabric1.Allowance

inductive Load where
  | fixed (amount : Nat)
  | copy (index : Nat)
  | both (left right : Load)
  | either (left right : Load)

def peak (f : Nat → Nat) : Load → Nat
  | .fixed n => n
  | .copy i => f i
  | .both a b => peak f a + peak f b
  | .either a b => max (peak f a) (peak f b)

def Covers (system : Load) (budget allowance : Nat) : Prop :=
  ∀ f : Nat → Nat, (∀ i, f i ≤ allowance) → peak f system ≤ budget

theorem monotone (system : Load) (f g : Nat → Nat) (h : ∀ i, f i ≤ g i) :
    peak f system ≤ peak g system := by
  induction system with
  | fixed _ => exact Nat.le_refl _
  | copy i => exact h i
  | both _ _ l r => exact Nat.add_le_add l r
  | either _ _ l r => simp only [peak]; omega

/-- The uniform assignment is itself permitted. It dominates every vector
    of independently chosen amounts up to the proposed allowance. -/
theorem uniform (system : Load) (budget allowance : Nat) :
    Covers system budget allowance ↔ peak (fun _ => allowance) system ≤ budget := by
  constructor
  · intro h
    exact h (fun _ => allowance) (fun _ => Nat.le_refl _)
  · intro h f bound
    exact Nat.le_trans (monotone system f (fun _ => allowance) bound) h

theorem cutoff (system : Load) (budget maximum : Nat)
    (ok : peak (fun _ => maximum) system ≤ budget)
    (over : budget < peak (fun _ => maximum + 1) system) (x : Nat) :
    Covers system budget x ↔ x ≤ maximum := by
  rw [uniform]
  constructor
  · intro passed
    by_cases h : maximum + 1 ≤ x
    · have above := monotone system (fun _ => maximum + 1) (fun _ => x) (fun _ => h)
      omega
    · omega
  · intro h
    exact Nat.le_trans (monotone system (fun _ => x) (fun _ => maximum) (fun _ => h)) ok

theorem blocked (system : Load) (budget : Nat)
    (over : budget < peak (fun _ => 0) system) (x : Nat) :
    ¬ Covers system budget x := by
  intro h
  exact Nat.not_le_of_lt over (h (fun _ => 0) (fun _ => Nat.zero_le x))

end Fabric1.Allowance
`;
