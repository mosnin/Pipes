import {z} from "zod";
import {fail} from "../format";

const mask=z.number().int().min(0).max(2**30-1);
const digits=z.string().regex(/^(0|[1-9][0-9]{0,24})$/);
const leaf=z.tuple([mask,digits,digits,digits,digits]);
export const relations=z.strictObject({
  leaves:z.array(z.array(leaf).max(128)).min(1).max(32),
  masks:z.array(z.tuple([mask,mask])).max(31)
});
type Tally=bigint[];
type Table={id:string;rows:Map<number,Tally>;support?:number};
type Group={children:number;selected:string;unknown:{count:string};local:{count:string};eligible:string};

const kernel=`-- The input for each coupled block is a list of disjoint sets of cases.
-- Three bits represent one common condition. Zero is an absent label.
-- The overlap mask selects the labels shared by both incoming sets.
-- The retained mask keeps only labels needed outside the current scope.
namespace Conditions

abbrev Slice := Nat × Tally
abbrev Table := List Slice

def plus (a b : Tally) : Tally :=
  ⟨a.total + b.total, a.unknown + b.unknown,
   a.failed + b.failed, a.eligible + b.eligible⟩

theorem add_valid (a b : Tally) (ha : Valid a) (hb : Valid b) : Valid (plus a b) := by
  unfold Valid at *
  simp only [plus]
  omega

def total (s : Table) : Tally :=
  s.foldl (fun acc r => plus acc r.2) ⟨0,0,0,0⟩

def collect (key : Nat) (amount : Tally) : Table → Table
  | [] => [(key, amount)]
  | p :: rest =>
    if p.1 = key then (key, plus p.2 amount) :: rest
    else p :: collect key amount rest

def project (overlap kept : Nat) (left right : Table) : Table :=
  left.foldl (fun table a =>
    right.foldl (fun t b =>
      if (a.1 &&& overlap) = (b.1 &&& overlap) then
        collect ((a.1 ||| b.1) &&& kept) (combine a.2 b.2) t
      else t) table) []

end Conditions
`;

function fields(bits:number,labels=false){
  let result=0;
  for(let j=0;j<30;j+=3){
    const n=(bits>>>j)&7;
    if(labels?n===7:n!==7&&n!==0)fail("Invalid state mask.");
    if(n)result|=7<<j;
  }
  return result;
}
const tuple=(v:(bigint|string)[])=>"⟨"+v.join(", ")+"⟩";

/** The arithmetic checker takes the conditional populations of the coupled
 * blocks and their boundary masks as input. It recomputes every compatible
 * pair and checks each projected table by kernel reduction. No expression,
 * label or user-provided name is interpolated into the program. */
export function conditional(groups:Group[],e:z.infer<typeof relations>){
  const stack:Table[]=[],defs=[kernel],tests:string[]=[];
  let part=0,operation=0,step=0,comparisons=0,written=0;
  function describe(rows:Map<number,Tally>,support:number|undefined){
    const id="states"+step++;
    written+=rows.size;
    if(written>600)fail("Narrow the shared conditions before requesting a certificate.");
    defs.push("def "+id+" : Conditions.Table := ["+
      [...rows.entries()].map(([tag,v])=>"("+tag+", "+tuple(v)+")").join(", ")+"]");
    return {id,rows,support};
  }
  function first(){
    const rows=new Map<number,Tally>();
    const source=e.leaves[part++];
    if(!source)fail("Missing conditional population.");
    let support:number|undefined;
    for(const [key,...counts] of source){
      const mask=fields(key,true);
      if(rows.has(key)||support!==undefined&&mask!==support)fail("Inconsistent conditional state keys.");
      const v=counts.map(BigInt);
      if(!v[0]||v[0]>128n||v[0]!==v[1]+v[2]+v[3])fail("Check the block populations.");
      rows.set(key,v);
      support=mask;
    }
    const out=describe(rows,support);
    tests.push("("+out.id+".all fun r => decide (Valid r.2)) = true");
    return out;
  }
  function join(left:Table,right:Table){
    const rule=e.masks[operation++];
    if(!rule)fail("Missing shared condition masks.");
    const [common,retain]=rule.map(n=>fields(n));
    const a=left.support,b=right.support;
    if(a!==undefined&&b!==undefined&&(
      (a&b)!==common||(retain&(a|b))!==retain||(retain&(a^b))!==(a^b)
    ))fail("Condition masks disagree with the boundary labels.");
    comparisons+=left.rows.size*right.rows.size;
    if(comparisons>1600)fail("Use fewer shared states for the certificate.");
    const rows=new Map<number,Tally>();
    for(const [x,u] of left.rows)for(const [y,v] of right.rows){
      if((x&common)!==(y&common))continue;
      const key=(x|y)&retain;
      const out=rows.get(key)??[0n,0n,0n,0n];
      const total=u[0]*v[0],ok=u[3]*v[3];
      const known=(u[0]-u[1])*(v[0]-v[1]);
      out[0]+=total;
      out[1]+=total-known;
      out[2]+=known-ok;
      out[3]+=ok;
      rows.set(key,out);
    }
    const out=describe(rows,retain);
    // Replace each result by the literal table on the next step. This keeps
    // the kernel work proportional to the join size, even for deep systems.
    defs.push("theorem step"+operation+" : "+out.id+" = Conditions.project "+
      common+" "+retain+" "+left.id+" "+right.id+" := by decide +kernel");
    return out;
  }
  for(const [i,g] of groups.entries()){
    if(g.children>stack.length)fail("Check child counts.");
    const table=g.children?stack.splice(stack.length-g.children).reduce(join):first();
    const key="g"+i;
    defs.push("def "+key+" : Tally := "+tuple([g.selected,g.unknown.count,g.local.count,g.eligible]));
    tests.push(key+" = Conditions.total "+table.id,"Valid "+key);
    stack.push(table);
  }
  if(stack.length!==1||part!==e.leaves.length||operation!==e.masks.length||stack[0].support)
    fail("Expected one closed system with all condition tables consumed.");
  return {root:"g"+(groups.length-1),defs:defs.join("\n"),proof:tests.join(" ∧\n    ")};
}
