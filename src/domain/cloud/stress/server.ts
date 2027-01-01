import {z} from "zod";
import {RunError} from "@/domain/runs/engine";
import {assignedReport,checkRetest} from "./retest";
import {invalid,parse} from "../plan";
import type {Report,Version} from "../records";
import {instanceOf} from "../hierarchy";
import {caseSummary,explain} from "./timeline";
import {claimSchema,mixSchema} from "./schema";
import {trialCounts} from "./counts";
import {challenge} from "./trials";
import {assess,describeDecision,decisionReceipt,evidence} from "./assess";

const query=mixSchema.extend({
  path:z.number().int().min(1).max(32).optional(),
  incident:z.enum(["normal","slow","outage"]).optional(),
  offset:z.number().int().min(0).optional(),
  counts:z.literal(true).optional(),
  show:z.enum(["summary","paths","region"]).default("summary")
});

/** A compact receipt for MCP clients. Full trials never need to
 * enter a model's context. Detail is restricted to a requested path. */
export async function inspectStress(source:Version,report:Report,raw:unknown) {
  const q=parse(query,raw);
  if(q.counts&&(q.show!=="summary"||q.path!==undefined))invalid("Choose numeric counts or a path detail.");
  if(q.path!==undefined&&q.show!=="summary")invalid("Choose one path or a full table.");
  if(q.incident&&!q.path||q.offset!==undefined&&!q.incident)invalid("For a failure use path and incident. Offset pages its trace.");
  const study=await challenge(source,report,q.comparisons);
  const proof=await evidence(study,q);
  const {expected}=proof;
  const policy=assess(study,q);
  const summary=decisionReceipt(proof,source,report);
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
  return q.counts?{...summary,counts:trialCounts(study)}:summary;
}

export async function verifyStress(source:Version,report:Report,raw:unknown){
  const q=parse(claimSchema,raw);
  const study=await challenge(source,report,q.comparisons);
  const proof=await evidence(study,q);
  if(proof.expected!==q.expected)invalid("The study, policy or operating range changed. Check the stress test again.");
  if(proof.verdict!=="review")invalid(describeDecision(proof.verdict));
  return proof;
}

/** The UI never authorizes the release. Rebuild the fresh evidence from
 * immutable records inside the same service used by all review routes. */
export async function verifyRetest(version:Version,entry:Report){
  if(!version.stress?.retest)return;
  if(!assignedReport(version,entry))throw new RunError("release_gate","Use the assigned retest for this draft.");
  const {mix,shift,comparisons}=version.stress;
  const proof=await evidence(await challenge(version,entry,comparisons),{mix,shift,comparisons});
  const issue=checkRetest(version,entry,proof);
  if(issue)throw new RunError("release_gate",issue);
}
