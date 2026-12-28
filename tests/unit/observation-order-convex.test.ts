// @vitest-environment node
import {afterEach,expect,it,vi} from "vitest";
import {convexWorld,localProvider} from "../support/convex-world";
import {catalog} from "@/domain/cloud/catalog";
import {projects} from "@/domain/cloud/projects";
import {createRunService} from "@/domain/runs/service";
import {createBoundedServices} from "@/domain/services/bounded";
import {createConvexRepositories} from "@/lib/repositories/convex";
import {studioService} from "@/domain/studio/service";
import {assemble} from "@/domain/studio/assemble";
import {checkTransition} from "@/domain/studio/transitions/agent";
import {shiftTransfer} from "@/domain/studio/examples/shift-transfer";
import {observationOrder,compareObservation} from "@/domain/cloud/timed/order";
import {groups} from "@/domain/cloud/timed/protocol";
import {historyFor} from "@/domain/cloud/timed/ledger";
import {recordDigest,runObservation,sealObservation,type JobRecord} from "../../integrations/fabric1/observations.mjs";
import {openWorkSession} from "../../workers/signals/session";
import {POST} from "@/app/api/mcp/route";

vi.mock("@/lib/admetos/events",async(original)=>({...await original<typeof import("@/lib/admetos/events")>(),drainSoon:vi.fn()}));
vi.mock("@/lib/composition/repositories",()=>({getRepositories:()=>createConvexRepositories()}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});

for(const backend of ["fixture","convex"])it.skipIf(backend==="convex"&&process.env.FABRIC1_LOAD!=="local")(
  "recovers an observation receipt across independent nested handoffs through MCP in "+backend,async()=>{
    const {repos,owner}=await (backend==="convex"?localProvider():convexWorld());
    await repos.entitlements.upsertPlanState({workspaceId:owner.workspaceId,plan:"Builder",status:"active"});
    const runtime={repos,runs:createRunService(repos),now:Date.now};
    const versions=catalog(runtime),jobs=projects(runtime),studio=studioService(repos);
    const {protocol}=createBoundedServices(repos);
    const a=assemble(shiftTransfer()),{id:source}=await studio.save(owner,a.book);
    const rule={bound:0,agents:2,workers:{"east.moved":2},before:[["east.moved","west.moved"]]};
    const check=await checkTransition(a,{preset:"transfer",rule,show:"timed",timing:{}});
    if(!("digest" in check))throw Error("Missing timing.");
    const child=await versions.timed(owner,{source,preset:"transfer",rule,expected:check.digest});
    async function publish(version:string){
      const evaluation=await versions.evaluateVersion(owner,version,{trials:128,seed:11});
      await versions.review(owner,version,"publish",evaluation.id);
    }
    await publish(child.id);
    const parent=await versions.combine(owner,{name:"Facilities",goal:"Use independent office records.",
      wiring:{parts:[{id:"first",version:child.id},{id:"second",version:child.id}]}});
    await publish(parent.id);
    const {id}=await jobs.start(owner,parent.id,"Owner context","start");
    const groupsInPlan=groups(parent.plan);
    const grants:string[]=[];
    async function observer(name:string,lost:number){
      const grant=await protocol.createToken(owner,{name,capabilities:["runs:write"],mcpTools:["work_project"]});
      grants.push(grant.id);
      return openWorkSession({FABRIC_MCP_URL:"https://fabric1.si/api/mcp",FABRIC_WORKER_TOKEN:grant.secret},async r=>{
        const ask=await r.clone().json();
        const reply=await POST(r);
        if(ask.method==="tools/call"&&ask.params.arguments.op==="report"&&lost-->0)throw new TypeError("dropped");
        return reply;
      });
    }
    try{
      const seats=[await observer("First",2),await observer("Second",1)];
      for(const [site,g] of groupsInPlan.entries()){
        const delay=site?3:1;
        for(const [round,stage] of g.stages.entries()){
          const {project}=await jobs.detail(owner,id);
          const packages=await Promise.all(stage.members.map(async t=>{
            const file=await sealObservation(observationOrder(project,parent.plan,t,Date.now(),5,false));
            const {subject}=file.order;
            const record:JobRecord={format:"fabric1.observed-job.v1",subject,evidence:"meters/"+t.id,value:1,
              issued:round?3+delay:0,arrived:round?4+delay:delay};
            return {file,record,t};
          }));
          const receipts=await Promise.all(packages.map(({file,record},i)=>runObservation(seats[i],file,record,{costMicros:423})));
          const after=await jobs.detail(owner,id);
          for(const [index,r] of receipts.entries()){
            const {t,record,file}=packages[index];
            expect(r).toMatchObject({calls:!site&&!round?3:2,status:!site&&!round&&!index?"check":"recorded",
              evidence:await recordDigest(file.order.subject,record)});
            expect(await compareObservation(after.project,parent.plan,t,false,file,r,record))
              .toMatchObject({matched:true,spent:423,seen:true,phase:"done"});
            const again=await runObservation(seats[index],file,record,{costMicros:423});
            expect(again).toMatchObject({status:"check",calls:1,reason:"verify_lease"});
          }
          expect(after.project.work[stage.review.id].phase).toBe("pending");
          const decision={checked:round?8:delay+1,reading:4,unit:g.program.bound.unit,evidence:"human/"+stage.review.id,
            ...(round?{handoff:{value:56,unit:g.program.handoff!.unit}}:{})};
          await jobs.execute(owner,id,{op:"decide",taskId:stage.review.id,approve:true,result:JSON.stringify(decision)},"verify-"+stage.review.id);
        }
      }
      const finished=await jobs.detail(owner,id,true);
      expect(finished.info).toMatchObject({state:"completed",spent:6*423});
      expect(groupsInPlan.map(g=>historyFor(parent.plan,finished.project,g.review.id).completed[1].issued)).toEqual([4,6]);
      expect(JSON.stringify(finished.events)).not.toContain("observer.fho_");
    }finally{
      for(const grant of grants)await protocol.revokeToken(owner,grant);
    }
  },150000);
