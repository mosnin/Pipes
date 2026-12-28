import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {adaptiveSchema,fail} from "../format";
import {specification} from "../invariance/model";
import {plain} from "../invariance/record";
import {duration,sweep} from "./duration";
import {follow,readings} from "./observe";
import {prepare} from "./partition";
import {pin,policyId} from "./record";
import {challenge,replayInput} from "./replay";
import {optimize} from "./search";

const query=z.strictObject({
  show:z.enum(["summary","sensors","tree","node","read","duration","trace","phases","file"]).default("summary"),
  spec:specification.optional(),design:adaptiveSchema.optional(),expected:policyId.optional(),
  id:z.string().regex(/^r[01]{0,6}$/).optional(),
  samples:readings.optional(),hold:z.number().nonnegative().optional(),
  grid:sweep.optional(),replay:replayInput.optional()
});

export async function inspectAdaptive(a:Assembly,options:unknown,offset=0,limit=6){
  const q=parse(query,options),{show}=q;
  if(!!q.id!==(show==="node"))fail("Use a node ID only with node.");
  if(show!=="read"&&(q.samples||q.hold!==undefined))fail("Use samples and hold only with read.");
  if(!!q.grid!==(show==="duration"))fail("Supply a grid only with duration.");
  if(q.replay&&!["trace","phases"].includes(show))fail("Use replay only with trace or phases.");
  if(offset&&["summary","read","node","file"].includes(show))fail("Page a list of results.");
  if(show==="read"&&!q.expected)fail("Use the expected ID from the policy summary before testing readings.");
  const s=prepare(a,q.design,q.spec),p=optimize(s);
  const file=await pin(a,p,q.spec);
  if(q.expected&&file.expected!==q.expected)fail("The source or measurement plan changed. Review this policy again.");
  const page=<T>(items:T[])=>{
    const end=offset+Math.min(16,limit);
    return {total:items.length,items:items.slice(offset,end),next:end<items.length?end:null};
  };
  const out=()=>{
    switch(show){
      case "summary":return {
        source:file.source,status:p.status,setting:p.setting.path,fixed:p.fixed.possible,horizon:p.horizon,
        timeUnit:p.timeUnit,tolerance:p.tolerance,leaves:p.leaves,depth:p.depth,
        cost:p.cost,margin:p.margin,sensors:p.sensors.length,boxes:p.work.boxes,
        ...(p.obstruction?{reason:p.obstruction.reason,conflict:p.obstruction.cell.contradictions[0]??
          [p.obstruction.cell.lower[0],p.obstruction.cell.upper[0]]}:{}),
        scope:"Declared continuous model, supplied cuts and error bounds only. No actuator control."};
      case "sensors":return page(p.sensors);
      case "tree":return page(p.nodes.map(({id,cost,cell,test})=>test?
        {id,cost,sensor:p.sensors[test.i].path,cut:p.sensors[test.i].cuts[test.k],acquire:test.cost}:
        {id,cost,command:cell.command,min:cell.min,max:cell.max}));
      case "node":{
        if(q.id==="r"&&!p.nodes.length)return {fixed:p.fixed,example:p.obstruction};
        return p.nodes.find(n=>n.id===q.id)??fail("Select an ID from the checked tree.");
      }
      case "read":return follow(p,q.samples,q.hold);
      case "duration":{
        const {trials,...info}=duration(s,q.grid!);
        return {...info,...page(trials)};
      }
      case "file":return {file};
      default:{
        const r=challenge(a,s,p,q.replay??{input:"threshold",start:"upper"});
        if(show==="phases")return {period:r.period,truth:r.base,...page(r.phases)};
        const {times,quantity,original,adaptive}=r;
        return {kind:r.kind,quantity,unit:r.unit,timeUnit:r.timeUnit,period:r.period,
          original:{first:original.first??null,drift:original.drift},adaptive:{first:adaptive.first??null,drift:adaptive.drift},
          ...page(times.map((time,i)=>({time,original:original.values[i],adaptive:adaptive.values[i]})))};
      }
    }
  };
  return plain({expected:file.expected,show,...out(),external_action_authorized:false});
}
