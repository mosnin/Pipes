import {z} from "zod";
import {invalid,parse} from "../plan";
import type {Report,Version} from "../records";
import {instanceOf} from "../hierarchy";
import {caseSummary,explain} from "./timeline";
import {claimSchema,mixSchema} from "./schema";
import {challenge} from "./trials";
import {assess,describeDecision,evidence} from "./assess";

const query=mixSchema.extend({
  path:z.number().int().min(1).max(32).optional(),
  incident:z.enum(["normal","slow","outage"]).optional(),
  offset:z.number().int().min(0).optional(),
  show:z.enum(["summary","paths","region"]).default("summary")
});

/** A compact receipt for MCP clients. Full trials never need to
 * enter a model's context. Detail is restricted to a requested path. */
export async function inspectStress(source:Version,report:Report,raw:unknown) {
  const q=parse(query,raw);
  if(q.path!==undefined&&q.show!=="summary")invalid("Choose one path or a full table.");
  if(q.incident&&!q.path||q.offset!==undefined&&!q.incident)invalid("For a failure use path and incident. Offset pages its trace.");
  const study=await challenge(source,report);
  const proof=await evidence(study,q);
  const {mix,shift,expected}=proof;
  const verdict=proof.verdict;
  const policy=assess(study,q);
  const summary={...proof,reason:describeDecision(verdict),perCell:study.trials,
    ...(verdict==="review"?{proposal:{report:report.id,stress:{mix,shift,expected}}}:{})};
  if(q.path!==undefined&&q.incident){
    const detail=explain(source,study,q.path,q.incident);
    return {engine:proof.engine,expected,source:source.id,report:report.id,...caseSummary(source,detail,q.offset)};
  }
  if(q.path!==undefined){
    const row=study.paths[q.path-1];
    if(!row)invalid("Use a path number from this stress test.");
    return {engine:proof.engine,expected,source:source.id,report:report.id,trials:study.trials,path:row.path,
      current:policy.current.rows[row.path-1],proposed:policy.proposed.rows[row.path-1],
      cells:row.cells.map(c=>{
        const task=c.incident?.proposed.task;
        const instance=task&&instanceOf(source.hierarchy,task);
        return {...c,...(instance?{location:{path:instance.path,task:instance.task}}:{})};
      })};
  }
  if(q.show==="region")return {...summary,axes:["normal","slow","outage"],
    region:{current:policy.current.safe,proposed:policy.proposed.safe,sampled:policy.proposed.observed}};
  if(q.show==="paths")return {...summary,
    columns:["path","status","lowest","lower","shiftLimit","losses"],
    rows:policy.proposed.rows.map((r,i)=>[r.path,r.status,r.min.rate,r.worst.rate,r.limit,
      study.paths[i].cells.reduce((sum,c)=>sum+c.losses,0)])};
  return summary;
}

export async function verifyStress(source:Version,report:Report,raw:unknown){
  const q=parse(claimSchema,raw);
  const study=await challenge(source,report);
  const proof=await evidence(study,q);
  if(proof.expected!==q.expected)invalid("The study, policy or operating range changed. Check the stress test again.");
  if(proof.verdict!=="review")invalid(describeDecision(proof.verdict));
  return proof;
}
