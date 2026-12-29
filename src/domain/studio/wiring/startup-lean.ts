import {fail} from "../format";
import type {Proof} from "./record";
import {tested,type Plan} from "./contingency";

const kernel=`import Std
/-!
# Startup decisions under interval observations

All measurements are integers in a common unit. A reading is a tuple.
Every point in a closed box is possible, including its boundary.
The list of layouts passing a case is an input to the theorem.
No assumption about the equations, continuous dynamics or physical plant.
-/

namespace Startup

structure Band where
  lo : Int
  hi : Int

variable {C S : Type} (box : C → S → Band) (ok : C → List Nat)

def Fits (i : C) (x : S → Int) : Prop :=
  ∀ k, (box i k).lo ≤ x k ∧ x k ≤ (box i k).hi

abbrev Meets (i j : C) : Prop :=
  ∀ k, (box i k).lo ≤ (box j k).hi ∧ (box j k).lo ≤ (box i k).hi

structure Valid (pick : C → Nat) : Prop where
  accepts : ∀ i, pick i ∈ ok i
  same : ∀ i j, Meets box i j → pick i = pick j

theorem unambiguous (pick : C → Nat) (h : Valid box ok pick)
    (i j : C) (x : S → Int) (left : Fits box i x) (right : Fits box j x) :
    pick i = pick j ∧ pick i ∈ ok j := by
  have equal := h.same i j fun k =>
    ⟨Int.le_trans (left k).1 (right k).2, Int.le_trans (right k).1 (left k).2⟩
  exact ⟨equal, equal.symm ▸ h.accepts j⟩

theorem consistent (choose : (S → Int) → Nat) (pick : C → Nat)
    (sane : ∀ i k, (box i k).lo ≤ (box i k).hi)
    (allowed : ∀ i, pick i ∈ ok i)
    (fixed : ∀ i x, Fits box i x → choose x = pick i) :
    Valid box ok pick := by
  refine ⟨allowed, ?_⟩
  intro i j cross
  let x := fun k => max (box i k).lo (box j k).lo
  have left : Fits box i x := by
    intro k
    dsimp [x]
    have := sane i k
    have := (cross k).2
    omega
  have right : Fits box j x := by
    intro k
    dsimp [x]
    have := sane j k
    have := (cross k).1
    omega
  exact (fixed i x left).symm.trans (fixed j x right)

theorem impossible (i : C) (group : List C)
    (connected : ∀ f, Valid box ok f → ∀ j ∈ group, f j = f i)
    (conflict : ∀ r ∈ ok i, ¬∀ j ∈ group, r ∈ ok j) :
    ¬∃ f, Valid box ok f := by
  rintro ⟨f, h⟩
  apply conflict _ (h.accepts i)
  intro j hj
  rw [← connected f h j hj]
  exact h.accepts j

end Startup
`;

// Exact binary64, including subnormals. Every finite value is an integer
// multiple of 2^-1074. A common power of two is cancelled for readability.
function ticks(value:number){
  if(!Number.isFinite(value))fail("A reading bound is not finite.");
  const buffer=new DataView(new ArrayBuffer(8));
  buffer.setFloat64(0,value);
  const bits=buffer.getBigUint64(0);
  const fraction=bits&((1n<<52n)-1n),exponent=bits>>52n&2047n;
  const numerator=exponent?(fraction+(1n<<52n))<<(exponent-1n):fraction;
  return value<0?-numerator:numerator;
}
function nat(n:number){
  if(!Number.isSafeInteger(n)||n<0||n>=12**12)fail("Invalid startup proof index.");
  return String(n);
}
function ints(values:number[]){return "["+values.map(nat).join(",")+"]";}

function table(rows:ReturnType<typeof tested>,x:Plan){
  const {chosen}=x.result;
  const indices=chosen?.inputs??x.signals.map((_,i)=>i);
  const pass=x.counts.map((count,i)=>{
    const allowed=rows.filter(r=>r.loss[i]!==null).map(r=>r.rank).sort((a,b)=>a-b);
    if(allowed.length!==count)fail("The passing layouts changed.");
    return allowed;
  });
  const coordinates=pass.map((_,i)=>indices.map(j=>{
    const s=x.signals[j];
    return [ticks(s.values[i]-s.tolerance),ticks(s.values[i]+s.tolerance)];
  }));
  const mask=coordinates.flat(2).reduce((m,v)=>m|v,0n);
  let shift=0n;
  while(shift<1074n&&(mask&(1n<<shift))===0n)shift++;
  const bounds=coordinates.map(row=>"["+row.map(([lo,hi])=>"⟨"+(lo>>shift)+","+(hi>>shift)+"⟩").join(",")+"]");
  return `
namespace Certificate
open Startup

-- Columns are readings by zero-based index in the startup settings.
-- One tick is 2^(-${1074n-shift}) in each reading's stated unit.
-- Case zero is nominal. Each subsequent row follows the supplied order.
-- Layout IDs reference the tested ranks in the companion JSON study.
abbrev C := Fin ${nat(pass.length)}
abbrev S := Fin ${nat(indices.length)}
def columns : List Nat := ${ints(indices)}
def bounds : List (List Band) := [${bounds.join(",")}]
def allowed : List (List Nat) := [${pass.map(ints).join(",")}]
def box (i : C) (k : S) := ((bounds[i.val]?.getD [])[k.val]?).getD ⟨0,-1⟩
def ok (i : C) := allowed[i.val]?.getD []

theorem sane : ∀ i k, (box i k).lo ≤ (box i k).hi := by decide +kernel
`;
}

function obstruction(x:Plan){
  const {witness,confusable}=x.result;
  if(!witness.length)fail("Use this proof for a routing conflict or a ready plan.");
  const first=nat(witness[0]);
  const seen=new Set([witness[0]]);
  const equalities=["    have e"+first+" : f "+first+" = f "+first+" := rfl"];
  while(witness.some(i=>!seen.has(i))){
    const bridge=confusable.find(([a,b])=>seen.has(a)!==seen.has(b))??fail("Missing overlap chain.");
    const [from,to]=seen.has(bridge[0])?bridge:[bridge[1],bridge[0]];
    seen.add(to);
    const i=nat(to),j=nat(from);
    equalities.push("    have e"+i+" : f "+i+" = f "+first+" := (h.same "+i+" "+j+" (by decide +kernel)).trans e"+j);
  }
  // Include all intermediate cases. A larger group cannot acquire a common layout.
  const cases=Array.from(seen);
  return `
def tied : List C := ${ints(cases)}
theorem noPlan : ¬∃ f, Valid box ok f := by
  apply impossible box ok ${first} tied
  · intro f h
${equalities.join("\n")}
    intro j hj
    simp [tied] at hj
    rcases hj with ${cases.map(()=>"rfl").join(" | ")}
${cases.map(i=>"    · exact e"+nat(i)).join("\n")}
  · decide +kernel

end Certificate
`;
}

export function startupProof(p:Proof,x:Plan){
  const n=p.request.loads.length+1;
  if(n!==x.counts.length||n<1||n>6||x.signals.length>12)fail("Check the startup dimensions.");
  const rows=tested(p);
  const prefix=kernel+table(rows,x);
  const {chosen}=x.result;
  if(!chosen)return prefix+obstruction(x);
  if(chosen.ranks.length!==n||chosen.ranks.some((r,i)=>!rows.some(t=>t.rank===r&&t.loss[i]!==null)))
    fail("Each selected layout must pass its case at both steps.");
  return prefix+`
def assigned : List Nat := ${ints(chosen.ranks)}
def pick (i : C) := assigned[i.val]?.getD 0
theorem checked : Valid box ok pick := by
  constructor <;> decide +kernel

theorem safeMatch (i j : C) (x : S → Int) (left : Fits box i x) (right : Fits box j x) :
    pick i = pick j ∧ pick i ∈ ok j :=
  unambiguous box ok pick checked i j x left right

end Certificate
`;
}
