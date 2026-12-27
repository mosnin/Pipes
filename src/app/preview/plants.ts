import {composeSystems,type Hierarchy} from "@/domain/cloud/hierarchy";
import {planOf,type Plan} from "@/domain/cloud/plan";
import type {Version} from "@/domain/cloud/records";
import {turnInstructions,compileTurns,type TurnOrigin} from "@/domain/cloud/turn-plan";
import {dispatch} from "@/domain/studio/schedules/dispatch";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {snapshot} from "@/domain/studio/release";
import {startingOrders} from "@/domain/studio/schedules/seed";
import {studySchema} from "@/domain/studio/study";
import type {Session} from "@/components/studio/library";

type Source={plan:Plan;sources?:string[];hierarchy?:Hierarchy;turns?:TurnOrigin};

/** Tab-only example. Even the fixture is built from a newly run study.
 * Both plants mount the same cell version twice. Each has its own
 * evidence and reviewer, then one final gate receives four transcripts. */
export async function plants(studio:Pick<Session,"save"|"archive"|"check">,register:(v:Source)=>Version){
  const a=assemble(example("shifts")),release=await snapshot(a);
  studio.save(release);
  const record=await studio.archive(release.id,studySchema.parse(startingOrders(a)));
  const d=dispatch(record.study,1);
  if((await studio.check(record.id)).status!=="matched")throw new Error("The example could not be replayed.");
  const request=await turnInstructions(record,release,d);
  const policy=await compileTurns(record,release,request);
  const cell=register({...policy,plan:{...policy.plan,name:"Press cell"}});
  const site=register(composeSystems({
    name:"Assembly plant",goal:"Collect one reviewed order from each of two press cells.",
    wiring:{parts:[{id:"first",label:"Press 1",version:cell.id},{id:"second",label:"Press 2",version:cell.id}]}
  },[cell]));
  const decision=register({plan:planOf({name:"Shift review",goal:"Check approved press orders.",
    tasks:[{id:"sign",title:"Review four cell orders",role:"Shift lead",kind:"approval",costMicros:0,durationMs:180_000,
      failureRate:0,instructions:"Check all four approved transcripts and their evidence in Turns. Record the independent shift review. No equipment is connected."}]})});
  return register(composeSystems({name:"Two-plant shift",goal:"Run four cells in two plants. Review each order before the shift lead sees the combined results.",
    wiring:{parts:[{id:"north",label:"North plant",version:site.id},{id:"south",label:"South plant",version:site.id},
      {id:"review",version:decision.id}],
      links:[{from:"north",to:"review",mode:"results"},{from:"south",to:"review",mode:"results"}]}
  },[site,decision]));
}

const requests=new Map([["north.first","A??A"],["north.second","A??B"],["south.first","B??A"],["south.second","B??B"]]);
export function incoming(path:string|undefined,turn:number){
  return path?requests.get(path)?.[turn-1]:undefined;
}
