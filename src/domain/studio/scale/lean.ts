import {z} from "zod";
import {sha256Hex} from "@/domain/runs/version";
import {fail,MAX_QUANTITY} from "../format";
import type {Report} from "./receipt";
import {conditional,relations} from "./conditional";

const count=z.string().regex(/^(0|[1-9][0-9]{0,24})$/);
const int=z.number().int().min(0);
const caps=z.array(int.max(MAX_QUANTITY)).max(16);
const format="fabric1.joint-proof.v1";
const schema=z.strictObject({
  format:z.literal(format),source:z.string().regex(/^fs_[a-f0-9]{64}$/),expected:z.string().regex(/^fx_[a-f0-9]{64}$/),
  base:caps,chosen:caps,baseline:count,fit:count,held:count,
  tree:z.array(z.tuple([int.max(96),count,count,count,count])).min(1).max(96),
  relations:relations.optional(),
  totals:z.array(z.tuple([z.array(int).max(16),count])).max(320),
  spend:z.tuple([int.max(1e9),z.array(int.min(1).max(1e6)).min(1).max(16),int.max(1e9)]).optional()
});

export function ledger(s:Report){
  const f=s.investment;
  return {
    format,source:s.source,expected:s.expected,base:s.pools.map(p=>p.limit),chosen:s.pools.map(p=>p.proposed),
    baseline:s.baseline.count,fit:s.root.fit.count,held:s.root.held.count,
    tree:s.groups.map(g=>[g.children,g.selected,g.unknown.count,g.local.count,g.eligible]),
    totals:s.buckets.map(b=>[b.values,b.count]),
    ...(s.coupling?{relations:s.coupling.evidence}:{}),
    ...(f?{spend:[f.budget,f.price,f.selected.cost]}:{})
  };
}

function validate(input:unknown){
  const q=schema.safeParse(input);
  if(!q.success)fail("Check the proof ledger. Use at most 96 groups and 320 totals.");
  const {base,chosen,baseline,fit,held,tree,totals,spend,source,expected}=q.data;
  if(chosen.length!==base.length||totals.some(([v,n])=>v.length!==base.length||n==="0")
    ||spend&&spend[1].length!==base.length)fail("Check the demand vectors and prices.");
  if(totals.length*Math.max(1,base.length)>1200)fail("Use at most 1,200 demand coordinates for a proof.");
  if(new Set(totals.map(([v])=>v.join(","))).size!==totals.length)fail("Merge repeated demand totals.");
  const groups=tree.map(([children,selected,u,l,eligible])=>
    ({children,selected,unknown:{count:u},local:{count:l},eligible}));
  const pools=base.map((limit,i)=>({limit,proposed:chosen[i]}));
  const buckets=totals.map(([values,count])=>({values,count}));
  const investment=spend?{budget:spend[0],price:spend[1],selected:{cost:spend[2],fit}}:undefined;
  return {source,expected,groups,pools,buckets,investment,relations:q.data.relations,baseline:{count:baseline},root:{fit:{count:fit},held:{count:held}}};
}
type Input=ReturnType<typeof validate>;

// Every fragment interpolated into the Lean program is a checked integer,
// a fixed table position, or a digest validated by the strict schema.
const kernel=`import Std

/-!
# Two questions about nested systems

A tally records population counts. A row records aggregate integer demands
and multiplicity after local checks. These values are inputs, not a theorem
about the source simulation. The budget proof quantifies over every integer
allocation from the original capacities through the stated ceiling.
-/

namespace Joint

structure Tally where
  total : Nat
  unknown : Nat
  failed : Nat
  eligible : Nat
  deriving DecidableEq

def Valid (a : Tally) := a.total = a.unknown + a.failed + a.eligible

instance (a : Tally) : Decidable (Valid a) := by unfold Valid; infer_instance

def combine (a b : Tally) : Tally :=
  ⟨a.total * b.total,
   a.unknown * b.total + (a.eligible + a.failed) * b.unknown,
   a.failed * (b.eligible + b.failed) + a.eligible * b.failed,
   a.eligible * b.eligible⟩

theorem conserve (a b : Tally) (ha : Valid a) (hb : Valid b) : Valid (combine a b) := by
  unfold Valid at *
  simp only [combine, ha, hb, Nat.add_mul, Nat.mul_add]
  omega

abbrev Caps (n : Nat) := Fin n → Nat
abbrev Row (n : Nat) := Caps n × Nat

variable {n : Nat}

def Below (a b : Caps n) : Prop := ∀ i, a i ≤ b i
instance (a b : Caps n) : Decidable (Below a b) := by unfold Below; infer_instance

def mass : List (Row n) → Nat
  | [] => 0
  | r :: rs => r.2 + mass rs

def score (p : Caps n) : List (Row n) → Nat
  | [] => 0
  | r :: rs => (if Below r.1 p then r.2 else 0) + score p rs

def held (p : Caps n) : List (Row n) → Nat
  | [] => 0
  | r :: rs => (if Below r.1 p then 0 else r.2) + held p rs

/-- Folding independent choices is valid for any deterministic vector rule.
    The rule carries simultaneous addition and exclusive maxima as special cases. -/
def pairs (op : Caps n → Caps n → Caps n) (a b : List (Row n)) : List (Row n) :=
  a.flatMap fun r => b.map fun s => (op r.1 s.1, r.2 * s.2)

theorem appendMass (a b : List (Row n)) : mass (a ++ b) = mass a + mass b := by
  induction a with
  | nil => simp [mass]
  | cons r a ih => simp [mass, ih, Nat.add_assoc]

theorem productMass (op : Caps n → Caps n → Caps n) (a b : List (Row n)) :
    mass (pairs op a b) = mass a * mass b := by
  have one (r : Row n) :
      mass (b.map fun s => (op r.1 s.1, r.2 * s.2)) = r.2 * mass b := by
    induction b with
    | nil => simp [mass]
    | cons s b ih => simp only [List.map_cons,mass,ih,Nat.mul_add]
  unfold pairs
  induction a with
  | nil => simp [mass]
  | cons r a ih => simp only [List.flatMap_cons,appendMass,one,ih,mass,Nat.add_mul]

/-- Merging equal signatures preserves coverage at every possible price point. -/
theorem coalesce (p r : Caps n) (s t : Nat) (rs : List (Row n)) :
    score p ((r,s) :: (r,t) :: rs) = score p ((r,s+t) :: rs) := by
  simp only [score]
  split <;> omega

theorem allocated (p : Caps n) (rows : List (Row n)) :
    score p rows + held p rows = mass rows := by
  induction rows with
  | nil => rfl
  | cons row rows ih =>
    simp only [mass, score, held]
    split <;> omega

theorem increasing (p q : Caps n) (rows : List (Row n)) (le : Below p q) :
    score p rows ≤ score q rows := by
  induction rows with
  | nil => exact Nat.le_refl _
  | cons r rows ih =>
    simp only [score]
    apply Nat.add_le_add _ ih
    by_cases h : Below r.1 p
    · have hq : Below r.1 q := fun i => Nat.le_trans (h i) (le i)
      simp [h,hq]
    · simp [h]

def bill (base price p : Caps n) : Nat :=
  ((List.finRange n).map (fun i => (p i - base i) * price i)).sum

theorem higher (base price p q : Caps n) (le : Below p q) :
    bill base price p ≤ bill base price q := by
  unfold bill
  generalize List.finRange n = indices
  induction indices with
  | nil => exact Nat.le_refl _
  | cons i is ih =>
    simp only [List.map_cons, List.sum_cons]
    exact Nat.add_le_add (Nat.mul_le_mul_right _ (Nat.sub_le_sub_right (le i) _)) ih

def edit (p : Caps n) (i : Fin n) (k : Nat) : Caps n :=
  fun j => if j = i then k else p j

inductive Cut (n : Nat) where
  | leaf
  | split (axis : Fin n) (k : Nat) (left right : Cut n)

variable (rows : List (Row n)) (base price : Caps n) (budget target paid : Nat)

/-- A box is unaffordable, cannot attain the target, or cannot improve
    on the incumbent even when cost is used as a tie breaker. -/
def audit (lo hi : Caps n) : Cut n → Bool
  | .leaf =>
    decide (budget < bill base price lo) ||
    decide (score hi rows < target) ||
    (decide (score hi rows = target) && decide (paid ≤ bill base price lo))
  | .split i k left right =>
    audit lo (edit hi i k) left && audit (edit lo i (k+1)) hi right

theorem bounds (p : Caps n) (afford : bill base price p ≤ budget)
    (tree : Cut n) (lo hi : Caps n)
    (hl : Below lo p) (hr : Below p hi)
    (ok : audit rows base price budget target paid lo hi tree = true) :
    score p rows ≤ target ∧ (score p rows = target → paid ≤ bill base price p) := by
  induction tree generalizing lo hi with
  | leaf =>
    have floor := higher base price lo p hl
    have ceiling := increasing p hi rows hr
    simp only [audit, Bool.or_eq_true, Bool.and_eq_true, decide_eq_true_eq] at ok
    omega
  | split i k l r il ir =>
    simp only [audit, Bool.and_eq_true] at ok
    by_cases h : p i ≤ k
    · apply il lo (edit hi i k) hl _ ok.1
      intro j
      by_cases e : j = i
      · simpa [edit,e] using h
      · simpa [edit,e] using hr j
    · apply ir (edit lo i (k+1)) hi _ hr ok.2
      intro j
      by_cases e : j = i
      · simp [edit,e]
        omega
      · simpa [edit,e] using hl j

end Joint
`;

function nat(x:number|string){
  if(typeof x==="number"&&!(Number.isSafeInteger(x)&&x>=0))fail("Use a nonnegative integer.");
  if(!/^(0|[1-9][0-9]{0,24})$/.test(String(x)))fail("Invalid count for a Lean proof.");
  return String(x);
}
const vector=(a:number[])=>"vec ["+a.map(nat).join(", ")+"]";

function tallies(s:Input){
  if(s.relations)return conditional(s.groups,s.relations);
  const stack:string[]=[],equations:string[]=[],defs:string[]=[];
  for(const [i,g] of s.groups.entries()){
    const tag="g"+i;
    const row=[g.selected,g.unknown.count,g.local.count,g.eligible].map(nat).join(", ");
    defs.push("def "+tag+" : Tally := ⟨"+row+"⟩");
    if(g.children){
      if(g.children>stack.length)fail("Check child counts.");
      const children=stack.splice(stack.length-g.children);
      const merged=children.reduce((p,t)=>"(combine "+p+" "+t+")");
      equations.push(tag+" = "+merged);
    }
    equations.push("Valid "+tag);
    stack.push(tag);
  }
  if(stack.length!==1)fail("Expected one root.");
  return {root:stack[0],defs:defs.join("\n"),proof:equations.join(" ∧\n    ")};
}

/** Branch until either the lowest price or the highest possible coverage
 * proves that no point in the box improves the proposed allocation. Split
 * only on observed demand thresholds and let Lean check all split bounds. */
function cut(s:Input){
  const {budget,price,selected}=s.investment!;
  const initial=s.pools.map(p=>p.limit);
  const target=BigInt(selected.fit);
  const rows=s.buckets.map(r=>({d:r.values,n:BigInt(r.count)}));
  const axes=initial.map((v,j)=>Array.from(new Set(rows.map(r=>r.d[j]).filter(d=>d>v))).sort((a,b)=>a-b));
  let nodes=0;
  function box(lo:number[],hi:number[],depth:number):string{
    if(++nodes>511||depth>64||nodes*rows.length*Math.max(1,lo.length)>18000)
      fail("This price certificate is large. Narrow the study or compare fixed limits.");
    const priceFloor=lo.reduce((a,x,i)=>Math.min(budget+1,a+(x-initial[i])*price[i]),0);
    if(priceFloor>budget)return ".leaf";
    let possible=0n;
    for(const {d,n} of rows)if(d.every((v,j)=>v<=hi[j]))possible+=n;
    if(possible<target||(possible===target&&priceFloor>=selected.cost))return ".leaf";
    let dim=-1,changes:number[]=[];
    for(const [i,values] of axes.entries()){
      const active=values.filter(x=>x>lo[i]&&x<=hi[i]);
      if(active.length>changes.length){dim=i;changes=active;}
    }
    if(dim<0)fail("The price certificate cannot establish this optimum.");
    const threshold=changes[Math.floor(changes.length/2)];
    const lower=hi.slice(),upper=lo.slice();
    lower[dim]=threshold-1;
    upper[dim]=threshold;
    return "(.split "+dim+" "+nat(threshold-1)+" "+box(lo,lower,depth+1)+" "+box(upper,hi,depth+1)+")";
  }
  const tree=box(initial,initial.map(()=>MAX_QUANTITY),0);
  return {nodes,tree};
}

export function render(input:unknown){
  const s=validate(input);
  const {root,defs,proof}=tallies(s);
  const w=nat(s.pools.length);
  const base=vector(s.pools.map(p=>p.limit)),proposal=vector(s.pools.map(p=>p.proposed));
  const rows=s.buckets.map(b=>"("+vector(b.values)+", "+nat(b.count)+")").join(",\n  ");
  let source=kernel+`
-- Source ${s.source}\n-- Joint study ${s.expected}
namespace CapacityCertificate
open Joint
set_option maxRecDepth 20000
set_option maxHeartbeats 4000000

abbrev Point := Caps ${w}
def vec (v : List Nat) : Point := fun i => v[i.val]?.getD 0

${defs}
theorem nested :
    ${proof} := by decide +kernel

def rows : List (Row ${w}) := [
  ${rows}]
def original : Point := ${base}
def proposed : Point := ${proposal}

theorem withinLimits :
    mass rows = ${root}.eligible ∧
    score original rows = ${nat(s.baseline.count)} ∧
    score proposed rows = ${nat(s.root.fit.count)} ∧
    held proposed rows = ${nat(s.root.held.count)} := by decide +kernel
`;
  if(s.investment){
    const {price,budget,selected}=s.investment;
    const {tree,nodes}=cut(s);
    source+=`
def price : Point := ${vector(price)}
def ceiling : Point := fun _ => ${MAX_QUANTITY}
def budget := ${nat(budget)}
def target := ${nat(s.root.fit.count)}
def paid := ${nat(selected.cost)}
def tree : Cut ${w} := ${tree}

theorem feasible :
    Below original proposed ∧ Below proposed ceiling ∧
    bill original price proposed = paid ∧ paid ≤ budget ∧
    score proposed rows = target := by decide +kernel

-- ${nodes} boxes. No assumption about a finite list of rival increases.
theorem verified :
    audit rows original price budget target paid original ceiling tree = true := by
  decide +kernel

theorem optimal (p : Point) (up : Below original p) (cap : Below p ceiling)
    (ok : bill original price p ≤ budget) :
    score p rows ≤ target ∧ (score p rows = target → paid ≤ bill original price p) :=
  bounds rows original price budget target paid p ok tree original ceiling up cap verified
`;
  }
  return source+"\nend CapacityCertificate\n";
}

export function jointProof(s:Report){return render(ledger(s));}

export async function proofSummary(s:Report,includeLedger=false){
  const data=ledger(s);
  const lean=render(data);
  return {format,claim:s.investment?"least_cost_maximum":"coverage",groups:s.groups.length,totals:s.buckets.length,
    ...(s.coupling?{condition_tables:s.coupling.evidence.leaves.length,condition_joins:s.coupling.evidence.masks.length}:{}),
    source_sha256:await sha256Hex(lean),bytes:new TextEncoder().encode(lean).length,
    ...(includeLedger?{ledger:data}:{})};
}
