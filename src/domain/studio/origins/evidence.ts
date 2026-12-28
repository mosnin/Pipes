import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { fail } from "../format";
import { type Solution, type Gate } from "./solve";
import { type Ledger } from "./ledger";

export const originFormat="fabric1.origins.v1";
export const maxProofBytes=16*1024*1024;

// Commit to the actual time-expanded capacities as well as the request.
// A transcendental function may differ by a final bit on another runtime.
// Fixed-length chunks bound peak memory even with 2,098-bit capacities.
// The first three certificate columns suffice to reconstruct this ID.
export async function ledgerId(g:Ledger){
  const hashes:string[]=[];
  for(let i=0;i<g.arcs.length;i+=4096){
    const rows=g.arcs.slice(i,i+4096).map(a=>a.u+" "+a.v+" "+a.cap+"\n");
    hashes.push(await sha256Hex(rows.join("")));
  }
  const header=originFormat+"\n"+g.nodes+" "+g.arcs.length+" "+g.scale+"\n";
  return "fl_"+await sha256Hex(header+hashes.join(""));
}
// Link the chosen names to the exact input and output masks on the wire.
// A reader holding an independently supplied ID can reject a relabeled claim.
export async function originId(balance:string,ledger:string,from:Gate,to:Gate,pick:Pick<Solution,"marked"|"goal">){
  const mask=pick.marked.map((x,i)=>x+2*pick.goal[i]).join("");
  return "fo_"+await sha256Hex(canonicalJson([originFormat,balance,ledger,from,to,mask]));
}

/** Text matrix for the independent checker. No display name, expression,
 * workspace data, unit strings or user-provided text goes into this file.
 * Bit 0 selects the lower cut side, bit 1 the upper. */
export function proofFile(g:Ledger,s:Solution,id:string){
  if(!/^fo_[a-f0-9]{64}$/.test(id))fail("Check the origin calculation ID.");
  const rows=[originFormat,id,[g.nodes,g.arcs.length,g.scale].join(" "),
    s.low.side.map((v,i)=>v+2*s.high.side[i]).join("")];
  let size=rows.reduce((n,x)=>n+x.length+1,0);
  for(let i=0;i<g.arcs.length;i++){
    const arc=g.arcs[i];
    const text=[arc.u,arc.v,arc.cap,s.marked[i],s.goal[i],s.low.allocation[i],s.high.allocation[i]].join(" ");
    size+=text.length+1;
    if(size>maxProofBytes)fail("Select a shorter interval before exporting a certificate.");
    rows.push(text);
  }
  return rows.join("\n")+"\n";
}
