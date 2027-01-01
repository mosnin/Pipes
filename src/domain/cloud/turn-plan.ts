import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { releaseId, type Release, type StudyRecord } from "@/domain/studio/release";
import { dispatch, type Dispatch } from "@/domain/studio/schedules/dispatch";
import { invalid, parse, planOf, policySchema, type TaskInput } from "./plan";
import { checkSharedText } from "./shared-text";
import { turnOwner, turnTable, type TurnTable } from "./turns";

export const turnSpec=z.strictObject({
  study:z.string().regex(/^sx_[a-f0-9]{32}$/),candidate:z.number().int().min(0).max(1),
  control:z.array(z.number().int().min(1).max(12)).max(6),
  expected:z.string().regex(/^[0-9a-f]{64}$/)
});
export type TurnSpec=z.infer<typeof turnSpec>;
export type TurnOrigin=TurnSpec & {
  engine:"fabric1.turns.v1";source:string;slots:number;fixed:number;states:number;
  orders:number;kept:number;paired:boolean;verified:boolean;overlap:number;unknown:number;
};

export function tableFor(record:StudyRecord,release:Pick<Release,"id"|"book">,d:Dispatch):TurnTable {
  if(release.id!==record.release || !record.study.spec.schedules || d.ids.length!==1 || !d.machine)
    invalid("Choose one tested design with a viable dispatch policy.");
  const {start,unit}=release.book.time;
  const {lanes,slots,cadence,prefix}=record.study.spec.schedules!;
  return parse(turnTable,{lanes,slots,cadence,start,unit,fixed:prefix,control:d.control,outcomes:d.game.outcomes});
}

export async function turnInstructions(record:StudyRecord,release:Pick<Release,"id"|"book">,d:Dispatch) {
  const table=tableFor(record,release,d);
  const spec={study:record.id,candidate:d.ids[0],control:d.control};
  const expected=await sha256Hex(canonicalJson(["fabric1.turns.v1",release.id,spec,table]));
  return {...spec,expected};
}

/** All streams share a single topology. Enumerating the choices in the
 * task DAG would grow exponentially and duplicate downstream reviews.
 * Store a table only at the entry and recompute the viable continuation
 * at claim and report. All timing values belong to the simulation. */
export function turnPlan(table:TurnTable,policy?:unknown) {
  const output="transcript",review="review",tasks:TaskInput[]=[];
  const id=(i:number)=>"turn_"+i;
  for(let k=1;k<=table.slots;k++) {
    const owner=turnOwner(table,k),local=owner==="dispatcher";
    const side=local?"build":"review";
    const depends=k>1?{needs:[id(k-1)],waitOnly:[id(k-1)]}:{};
    const label=local?"Choose a response":owner==="fixed"?"Verify the fixed request":"Read an outside request";
    tasks.push({id:id(k),title:"Turn "+k+" · "+label,role:local?"Dispatcher":"Intake",
      ...depends,turn:{step:k,...(k===1?{table}:{})},duties:[{group:output,side}],
      instructions:(local?"Use the observed prefix to choose a permitted stream. Record the basis for that choice.":
        "Read the independent request for this turn. Record only the stream it names. Stop on missing or inconsistent evidence.")+
        " Supply the ticket, lane number and a distinct evidence ID. No external action.",
      doneWhen:"Fabric1 accepted this turn against the current history.",skills:["record-policy-turn"],
      failureRate:0.02,durationMs:30_000,costMicros:10_000});
  }
  const last=id(table.slots);
  tasks.push({id:review,title:"Check the complete order",kind:"approval",needs:[last],role:"Reviewer",
    instructions:"Check the simulated inputs, order number, evidence references and identities. Approve only the transcript for downstream use.",
    doneWhen:"A person reviewed the evidence and recorded a decision.",failureRate:0,costMicros:0,durationMs:180_000});
  tasks.push({id:output,title:"Approved order",kind:"merge",needs:[last,review],waitOnly:[review],merge:[last]});
  const plan=planOf({name:"Dispatch · "+table.slots+" turns",tasks,
    goal:"Collect evidence for one schedule. Preserve all outside choices and keep every response within the tested policy. "+
      "Time labels refer to the model clock. Release a record of the reviewed order only.",
    policy:parse(policySchema.partial(),policy===undefined?{parallelism:1}:policy)});
  checkSharedText(plan);
  return plan;
}

/** Call with a workspace-scoped release and a matched replay. No event
 * trace, membership, machine or outcome table is accepted from a client. */
export async function compileTurns(record:StudyRecord,release:Release,spec:TurnSpec,policy?:unknown) {
  if(record.id!==spec.study||release.id!==record.release||release.id!==await releaseId(release.book))
    invalid("The dispatch study and its source must match.");
  const d=dispatch(record.study,spec.candidate,{control:spec.control});
  const request=await turnInstructions(record,release,d);
  if(spec.expected!==request.expected)invalid("The policy changed. Inspect the assignment again.");
  const table=tableFor(record,release,d);
  const plan=turnPlan(table,policy);
  const turns:TurnOrigin={...request,engine:"fabric1.turns.v1",source:release.id,
    slots:table.slots,fixed:table.fixed.length,states:d.machine!.states.length,orders:table.outcomes.length,
    kept:d.root.kept,overlap:d.exposure,paired:d.paired,verified:d.verified,
    unknown:table.outcomes.filter(x=>x==="unknown").length};
  return {plan,turns};
}
