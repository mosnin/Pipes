import { z } from "zod";
import { parse } from "@/domain/cloud/plan";
import type { Assembly } from "../assemble";
import { fail } from "../format";
import { releaseId } from "../release";
import { instruments } from "./plant";
import { choice, evaluate, explain, follow, inspect, packet, reading, signature, targets } from "./report";
import { refutation, safeChoice } from "./solve";

const query=z.strictObject({
  show:z.enum(["targets","sensors","summary","trials","positions","commands","branches","states","policy","controller","follow","path"]).default("summary"),
  plan:choice.optional(),
  expected:signature.optional(),
  at:z.number().int().nonnegative().optional(),
  command:z.number().int().nonnegative().optional(),
  history:z.array(reading).max(512).optional()
});

export async function inspectWatch(a:Assembly,value:unknown,offset=0,limit=6){
  const {show,plan,expected,at,command,history}=parse(query,value);
  const take=<T>(values:T[],cap=8)=>{
    const end=offset+Math.min(cap,limit);
    return {items:values.slice(offset,end),total:values.length,next:end<values.length?end:null};
  };
  if((show==="branches")!==(command!==undefined))fail("Specify a command index only for branches.");
  if((show==="follow")!==(history!==undefined))fail("Supply a history only with follow.");
  if(at!==undefined&&!["commands","branches","states","path","policy"].includes(show))fail("Use at on a position or controller row.");
  if(show==="targets"){
    if(plan||expected)fail("Choose a target before supplying a plan.");
    return {source:await releaseId(a.book),...take(targets(a))};
  }
  if(show==="sensors"){
    if(expected)fail("Use a fresh summary to check an expected reference.");
    const info=inspect(a,plan);
    return {source:await releaseId(a.book),plan:info.plan,...take(instruments(info.p))};
  }
  if(show!=="summary"&&!expected)fail("Give the expected reference from a fresh sensor summary.");
  if((show==="summary"||show==="controller")&&offset)fail("Use offset with a list.");
  const report=evaluate(a,plan);
  const file=await packet(a,report);
  if(expected&&expected!==file.expected)fail("System, readings or prices changed. Check this plan again.");
  const {x,p,design,cost}=report;
  function inspectResult(){
    if(show==="summary"){
      const {tests,...prices}=design;
      return {source:file.source,plan:file.plan,cost,result:explain(x),
        pricing:{...prices,tested:tests.length},device:file.device,
        meaning:"Clocked transitions. Each command must work in every active hidden state. Worst counts events off target. No execution authority."};
    }
    if(show==="trials")return take(design.tests);
    if(x.status==="unknown")fail("This check reached the limit on "+x.reason+".");
    if(show==="controller"){
      if(x.status!=="ready")fail("Choose a verified selection before exporting.");
      if(new TextEncoder().encode(JSON.stringify(x.device)).length>65536)
        fail("Use policy and page the controller rows or export from the studio.");
      return {device:file.device,controller:x.device};
    }
    if(show==="policy"||show==="follow"){
      if(x.status!=="ready")fail("Choose a verified selection before reading a controller.");
      const replay=history&&follow(x.device,history);
      const current=replay?replay.memory[replay.memory.length-1]:at??0;
      const row=x.device.memory[current]??fail("Unknown controller row.");
      const stopped=replay?.failed;
      return {device:file.device,view:x.device.view,row:current,rows:x.device.memory.length,stopped,
        command:stopped===undefined?row.command:undefined,...take(stopped===undefined?row.on:[],4)};
    }
    const {arena,partition}=x;
    const describe=(i:number)=>{
      const n=arena.nodes[i]??fail("Unknown observation position.");
      return {at:i,possible:n.possible.length,pending:n.pending.length,choices:n.choices.length,
        rank:partition.rank[i]<0?undefined:partition.rank[i],
        lost:partition.loss[i]<0?undefined:partition.loss[i],reason:n.reason,via:n.via};
    };
    if(show==="positions"){
      const end=offset+Math.min(limit,8);
      return {items:arena.nodes.slice(offset,end).map((_,i)=>describe(offset+i)),
        total:arena.nodes.length,next:end<arena.nodes.length?end:null};
    }
    const i=at??0,n=arena.nodes[i]??fail("Unknown observation position.");
    if(show==="path"){
      const rows=[];
      for(let v=n.via;v;v=arena.nodes[v.from].via){
        const c=arena.nodes[v.from].choices[v.choice];
        const step=c.branches[v.branch];
        rows.push({from:v.from,command:c.command===null?null:p.actions[c.command].id,reading:arena.readings[step.reading],to:step.to});
      }
      return take(rows.reverse(),4);
    }
    if(show==="states"){
      const pending=new Set(n.pending);
      const page=take(n.possible);
      return {at:i,...page,items:page.items.map(s=>({id:s,pending:pending.has(s),goal:p.positions[s].goal,unsafe:p.positions[s].unsafe}))};
    }
    if(show==="branches"){
      const c=n.choices[command!]??fail("Unknown command choice.");
      const bad=refutation(partition,i,c,!n.pending.length);
      const page=take(c.branches,4);
      return {at:i,command,...page,items:page.items.map(b=>({reading:arena.readings[b.reading],to:b.to,refutes:b===bad}))};
    }
    const page=take(n.choices);
    return {...describe(i),...page,items:page.items.map((c,j)=>({index:offset+j,
      id:c.command===null?null:p.actions[c.command].id,branches:c.branches.length,
      selected:partition.pick[i]===j,descending:safeChoice(partition,i,c)}))};
  }
  return {expected:file.expected,external_action_authorized:false,...inspectResult()};
}
