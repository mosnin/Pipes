import { z } from "zod";
import { fail } from "../format";
import { amount } from "./exact";
import { maximize, verify, zero, SINK, SOURCE, type Bound } from "./flow";
import { keyOf, traceLimits, type Door, type Label, type Ledger } from "./ledger";

const index=z.number().int().min(0).max(20000);
export const selection=z.strictObject({
  keys:z.array(z.string().min(1).max(2300)).min(1).max(traceLimits.terms),
  first:index.optional(),last:index.optional()
});
export type Selection=z.input<typeof selection>;
export type Gate={keys:string[];first:number;last:number};

export function gate(g:Ledger,doors:Door[],u?:Selection):Gate{
  const keys=u?.keys??[doors[0].key];
  if(!keys.length||keys.length>traceLimits.terms||new Set(keys).size!==keys.length)
    fail("Select up to 64 different entries on each side.");
  const first=u?.first??g.offset,last=u?.last??g.end;
  if(!Number.isInteger(first)||!Number.isInteger(last)||first<g.offset||last>g.end||first>=last)
    fail("Select a nonempty range inside the recorded interval.");
  if(keys.some(k=>!doors.some(d=>d.key===k)))fail("Use inlet and outlet keys from this boundary and interval.");
  return {keys:keys.slice().sort(),first,last};
}
type Line=Label&{first:number;last:number;count:number;volume:bigint};
function collect(g:Ledger,b:Bound,marked:Uint8Array,goal:Uint8Array,deliver:Uint8Array){
  const lines=new Map<string,Line>(),byDoor=new Map<string,bigint>();
  const delivered=Array<bigint>(g.end-g.offset+1).fill(zero);
  let check=zero;
  for(const [i,e] of g.arcs.entries()){
    if(e.v===SINK&&e.tag.kind!=="numeric"){
      const id=keyOf(e.tag);
      byDoor.set(id,(byDoor.get(id)??zero)+b.allocation[i]);
      if(deliver[i])delivered[1+e.step-g.offset]+=b.allocation[i];
    }
    if(!b.side[e.u]||b.side[e.v]||e.u===SOURCE&&!marked[i]||e.v===SINK&&!goal[i])continue;
    const key=(e.u===SOURCE?"from":e.v===SINK?"to":"within")+":"+keyOf(e.tag);
    const prev=lines.get(key)??{...e.tag,first:e.step,last:e.step+1,count:0,volume:zero};
    prev.count++;prev.volume+=e.cap;
    prev.first=Math.min(prev.first,e.step);prev.last=Math.max(prev.last,e.step+1);
    lines.set(key,prev);check+=e.cap;
  }
  if(check!==b.value)fail("The limiting transfers do not support this claim.");
  for(let i=1;i<delivered.length;i++)delivered[i]+=delivered[i-1];
  return {cut:[...lines].map(([id,v])=>({id,...v,volume:amount(v.volume,g.scale)})).sort((x,y)=>y.volume-x.volume),
    total:amount(check,g.scale),
    timeline:delivered.map(x=>amount(x,g.scale)),byDoor};
}

/** A marked subflow is a coloring of the recorded ledger. Saturate the
 * selected external inputs and conserve that color inside the network.
 * Maximizing its arrival elsewhere minimizes arrival at the destination. */
export function solve(g:Ledger,from?:Selection,to?:Selection){
  const input=gate(g,g.inputs,from),output=gate(g,g.outputs,to);
  const left=new Set(input.keys),right=new Set(output.keys);
  const count=g.arcs.length;
  const marked=new Uint8Array(count),goal=new Uint8Array(count),other=new Uint8Array(count);
  let supply=zero,demand=zero;
  const supplySteps=Array<bigint>(g.end-g.offset+1).fill(zero);
  const demandSteps=supplySteps.slice();
  for(const [i,e] of g.arcs.entries()){
    if(e.u===SOURCE&&left.has(keyOf(e.tag))&&e.step>=input.first&&e.step<input.last){
      marked[i]=1;supply+=e.cap;supplySteps[e.step-g.offset+1]+=e.cap;
    }
    if(e.v===SINK){
      if(right.has(keyOf(e.tag))&&e.step>=output.first&&e.step<output.last){
        goal[i]=1;demand+=e.cap;demandSteps[e.step-g.offset+1]+=e.cap;
      }else other[i]=1;
    }
  }
  if(!supply||!demand)fail("No material moved through a selected port in this interval. Expand its range.");
  const meter={remaining:traceLimits.scans as number};
  const bound=(mask:Uint8Array)=>{
    const b=maximize(g.nodes,g.arcs,marked,mask,meter);
    if(!verify(g.nodes,g.arcs,marked,mask,b))fail("Could not verify the marked allocation and its separating cut.");
    return b;
  };
  const high=bound(goal),low=bound(other);
  const least=supply-low.value,most=high.value;
  const min0=supply+demand-g.total-g.residualIn;
  const lower=min0>zero?min0:zero,upper=supply<demand?supply:demand;
  if(least<lower||most>upper||least>most)fail("The trace conflicts with the aggregate balance.");
  const n=(v:bigint)=>amount(v,g.scale);
  const minimum=collect(g,low,marked,other,goal),maximum=collect(g,high,marked,goal,goal);
  for(let i=1;i<supplySteps.length;i++){
    supplySteps[i]+=supplySteps[i-1];
    demandSteps[i]+=demandSteps[i-1];
  }
  const total=n(supply);
  if(minimum.timeline.at(-1) !== n(least)||maximum.timeline.at(-1) !== n(most))
    fail("The allocation does not match the two reported endpoint volumes.");
  const result={
    input,output,supply:total,demand:n(demand),minimum:n(least),maximum:n(most),
    aggregate:[n(lower),n(upper)] as [number,number],spread:n(most-least),
    residualIn:n(g.residualIn),residualOut:n(g.residualOut),nodes:g.nodes-2,arcs:count,scans:traceLimits.scans-meter.remaining,
    cuts:{minimum:{total:minimum.total,lines:minimum.cut},maximum:{total:maximum.total,lines:maximum.cut}},
    history:{supply:supplySteps.map(n),demand:demandSteps.map(n),minimum:minimum.timeline,maximum:maximum.timeline},
    // These amounts are two feasible allocations, not per-row extrema.
    destinations:g.outputs.map(d=>({...d,atMinimum:n(minimum.byDoor.get(d.key)??zero),atMaximum:n(maximum.byDoor.get(d.key)??zero)}))
  };
  return {result,low,high,marked,goal};
}
export type Solution=ReturnType<typeof solve>;
export type OriginResult=Solution["result"];
