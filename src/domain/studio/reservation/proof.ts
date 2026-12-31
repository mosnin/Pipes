import {fail,BOUNDS,MAX_QUANTITY} from "../format";
import type {Certificate} from "./review";
import {template} from "./receipt-template";

// Only bounded natural numbers, generated constructors and fixed-format
// reference digests may reach the standalone Lean source. No model names,
// equations, user labels, markup or uploaded proof text.
function nat(n:number,max=Number.MAX_SAFE_INTEGER){
  if(!Number.isSafeInteger(n)||n<0||n>max)fail("Check the capacity proof inputs.");
  return String(n);
}

function tree(c:Certificate,subset?:ReadonlySet<number>){
  const {rows}=c;
  if(!rows.length||rows.length>BOUNDS.parts+1)fail("Check the capacity proof size.");
  const groups=rows.map(()=>[] as number[]);
  const depth=new Uint8Array(rows.length);
  for(const [i,[p,x,k]] of rows.entries()){
    if(!Number.isInteger(p)||(i===0?p!==-1:p<0||p>=i)||!(k===0||k===1)||x===null&&k!==0)
      fail("Check the schedule and parent rows.");
    if(i){
      depth[i]=depth[p]+1;
      if(depth[i]>BOUNDS.depth)fail("Reduce the depth of the installation.");
      groups[p].push(i);
    }
  }
  // Balanced groups bound parser depth even for one very wide parent.
  function group(list:string[],exclusive:boolean):string{
    if(list.length===1)return list[0];
    const i=Math.ceil(list.length/2);
    return "(."+(exclusive?"choice":"both")+" "+group(list.slice(0,i),exclusive)+" "+group(list.slice(i),exclusive)+")";
  }
  function part(i:number):string{
    const [,x,k]=rows[i];
    const v=x??(subset?(subset.has(i)?c.experiment.amount:0):null);
    const own=v===null?".missing":"(.amount "+nat(v,MAX_QUANTITY)+")";
    return groups[i].length?"(.both "+own+" "+group(groups[i].map(part),k===1)+")":own;
  }
  return part(0);
}

export function reservationProof(c:Certificate){
  if(!/^fs_[a-f0-9]{64}$/.test(c.source)||!/^fcap_[a-f0-9]{64}$/.test(c.expected))
    fail("Use a complete reservation receipt.");
  const e=c.evidence;
  const q=e.last?nat(e.last.amount,MAX_QUANTITY):undefined;
  const numeric=(n:number)=>nat(n,MAX_QUANTITY*(BOUNDS.parts+1));
  const lines=[template,
    "-- Installed resource "+nat(c.pool)+" of "+c.source,
    "-- Review "+c.expected,
    "-- Unknown amounts stay visible. The result assumes the declared schedule.",
    "namespace Fabric1.Installed","open Receipt","set_option maxRecDepth 8192","set_option maxHeartbeats 2400000",
    "def resource : Tree := "+tree(c),
    "def budget : Nat := "+nat(e.limit,MAX_QUANTITY),
    "theorem inputs : valid resource = true := by decide",
    "theorem budget_bound : budget ≤ 2147483647 := by decide",
    "theorem coverage : leaves resource = "+nat(e.instances)+" ∧ omitted resource = "+nat(e.missing)+" := by decide",
    "theorem measured : peak resource = "+numeric(e.known)+" := by decide",
    "theorem sharp : Use resource "+numeric(e.known)+" ∧ Fits resource "+numeric(e.known)+" :=",
    "  exact_peak resource _ measured"];
  if(e.status==="over"){
    lines.push(
      "theorem exceeds : budget < peak resource := by decide",
      "theorem rejected : ¬ Fits resource budget := by",
      "  exact fun h => Nat.not_le_of_lt exceeds ((fits_iff _ _).mp h)",
      "theorem remains_over (t : Tree) (h : Completion resource t) : ¬ Fits t budget :=",
      "  still_over h exceeds",
      "theorem no_allowance (q : Nat) : ¬ Covers resource budget q :=",
      "  cannot_cover resource budget exceeds q");
  }else{
    lines.push(
      "theorem declared_bound : Fits resource budget :=",
      "  (fits_iff resource budget).mpr (by decide)");
    if(e.missing>0&&q!==undefined){
      lines.push(
        "def allowance : Nat := "+q,
        "theorem at_ceiling : peak (fill allowance resource) = "+numeric(e.last!.peak)+" := by decide",
        "theorem covers_all : Covers resource budget allowance :=",
        "  (covers_iff resource budget allowance).mpr (by decide)");
      if(e.first){
        lines.push(
          "theorem over_next : peak (fill (allowance + 1) resource) = "+numeric(e.first.peak)+" := by decide",
          "theorem largest (q : Nat) : Covers resource budget q ↔ q ≤ allowance :=",
          "  threshold resource budget allowance (by decide) (by decide) q");
      }else{
        lines.push(
          "theorem all_amounts (q : Nat) (h : q ≤ 2147483647) : Covers resource budget q :=",
          "  all_bounded resource budget 2147483647 (by decide) q h");
      }
    }
  }
  const x=c.experiment,m=x.minimum;
  lines.push(
    "def request : Nat := "+nat(x.amount,MAX_QUANTITY),
    "theorem request_bound : request ≤ 2147483647 := by decide",
    "theorem all_at_request : peak (fill request resource) = "+numeric(x.peak)+" := by decide");
  if(m===null){
    lines.push(
      "theorem unbroken : Covers resource budget request :=",
      "  (covers_iff resource budget request).mpr (by decide)");
  }else{
    lines.push(
      "def count : Nat := "+nat(m,BOUNDS.parts+1),
      "def failing : Tree := "+tree(c,new Set(x.selected)),
      "theorem completion : Assign request resource failing := fits_assignment (by decide)",
      "theorem replay : peak failing = "+numeric(x.replay)+" := by decide",
      "theorem charged : added resource failing = count := by decide",
      "theorem overrun : ¬ Fits failing budget :=",
      "  fun h => Nat.not_le_of_lt (show budget < peak failing by decide) ((fits_iff _ _).mp h)");
    if(m>0){
      lines.push(
        "theorem no_smaller (b : Tree) (h : Assign request resource b) (k : added resource b < count) :",
        "    Fits b budget :=",
        "  fewer (k := count - 1) (by decide) b h (by omega)");
    }
  }
  lines.push("end Fabric1.Installed","");
  return lines.join("\n");
}
