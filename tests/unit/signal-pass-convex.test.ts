// @vitest-environment node
import {afterEach,expect,it,vi} from "vitest";
import {convexWorld,localProvider} from "../support/convex-world";
import {catalog} from "@/domain/cloud/catalog";
import {projects} from "@/domain/cloud/projects";
import {createRunService} from "@/domain/runs/service";
import {createBoundedServices} from "@/domain/services/bounded";
import {createConvexRepositories} from "@/lib/repositories/convex";
import {studioService} from "@/domain/studio/service";
import {shiftingService} from "@/domain/studio/examples/shifting";
import {assemble} from "@/domain/studio/assemble";
import {search} from "@/domain/studio/recourse/search";
import {pin} from "@/domain/studio/recourse/record";
import {groups} from "@/domain/cloud/signals/protocol";
import {roundState} from "@/domain/cloud/signals/round";
import {executePass} from "@/domain/cloud/signals/execute-pass";
import {draftPass,compareReceipt,seal,type SignalRole} from "@/domain/cloud/signals/pass";
import {openWorkSession} from "../../workers/signals/session";
import {POST} from "@/app/api/mcp/route";

vi.mock("@/lib/admetos/events",async(original)=>({...await original<typeof import("@/lib/admetos/events")>(),drainSoon:vi.fn()}));
vi.mock("@/lib/composition/repositories",()=>({getRepositories:()=>createConvexRepositories()}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});

for(const backend of ["fixture","convex"])it.skipIf(backend==="convex"&&process.env.FABRIC1_LOAD!=="local")(
  "enforces separately pinned Worker claims through the real MCP route and two sibling rounds in "+backend,async()=>{
    const {repos,owner}=await (backend==="convex"?localProvider():convexWorld());
    await repos.entitlements.upsertPlanState({workspaceId:owner.workspaceId,plan:"Builder",status:"active"});
    const runtime={repos,runs:createRunService(repos),now:Date.now};
    const versions=catalog(runtime),jobs=projects(runtime),studio=studioService(repos);
    const {protocol}=createBoundedServices(repos);
    const model=assemble(shiftingService());
    const {id:source}=await studio.save(owner,model.book);
    const {expected,inspect}=await pin(model,search(model));
    const child=await versions.signals(owner,{source,expected,inspect,hold:.25});
    async function publish(version:string){
      const evaluation=await versions.evaluateVersion(owner,version,{trials:128,seed:11});
      await versions.review(owner,version,"publish",evaluation.id);
    }
    await publish(child.id);
    const pair=await versions.combine(owner,{name:"Paired desks",goal:"Verify local confirmations.",
      wiring:{parts:[{id:"south",version:child.id},{id:"north",version:child.id}]}});
    await publish(pair.id);
    const {id}=await jobs.start(owner,pair.id,"Private instruction.","start");
    const rounds=groups(pair.plan);
    expect(rounds).toHaveLength(2);
    const stamps=new Set<string>();
    const grants:string[]=[];
    async function side(role:SignalRole){
      const grant=await protocol.createToken(owner,{name:"Pass "+role,expiresInDays:7,
        capabilities:["runs:write"],mcpTools:["work_project"]});
      grants.push(grant.id);
      const credentials={FABRIC_MCP_URL:"https://fabric1.si/api/mcp",FABRIC_WORKER_TOKEN:grant.secret};
      let reports=0;
      const session=await openWorkSession(credentials,async request=>{
        const {method,params}=await request.clone().json();
        const reply=await POST(request);
        if(method==="tools/call"&&params.arguments.op==="report"&&++reports===1)
          throw TypeError("Lost reply after the database transaction");
        return reply;
      });
      return session;
    }
    try{
      const collectors=await side("Collector"),controllers=await side("Controller");
      const wrong={project:id,op:"claim",readOnly:true,taskId:rounds[0].samples[0].id,signal:true,role:"Collector",key:"wrong",
        signalGuard:{expected,cap:10000,pass:{attempt:1,review:rounds[1].review.id,version:pair.id,before:Date.now()+30000}}};
      expect(await collectors.call("work_project",wrong)).toMatchObject({structuredContent:{change:{type:"idle"}}});
      for(const [i,group] of rounds.entries()){
        for(const role of ["Collector","Controller"] as const){
          const snapshot=await jobs.detail(owner,id);
          const selected=(role==="Collector"?group.samples:group.controls).map(t=>t.id);
          const file=await seal(draftPass(group,snapshot.project,pair.plan,{
            side:role,ready:snapshot.info.ready,selected,now:Date.now(),minutes:5,parallel:2,sample:false
          }));
          const report=await executePass(file,{
            session:role==="Collector"?collectors:controllers,now:Date.now,costMicros:139,
            save:async key=>{expect(stamps.has(key)).toBe(false);stamps.add(key);},
            read:async q=>({ticket:q.ticket,unit:q.unit,value:i?1.2345678:-1.2345678,atMs:Date.now(),record:"r2.sample"})
          });
          expect(report.status).toBe("complete");
          const next=await jobs.detail(owner,id);
          expect(compareReceipt(group,next.project,report,false).confirmed).toBe(selected.length);
          expect(()=>compareReceipt(rounds[1-i],next.project,report,false)).toThrow();
          expect(report.calls).toBe(2*selected.length+(i?0:1));
          expect(next.project.work[group.review.id].phase).toBe("pending");
        }
        const review={op:"decide",taskId:group.review.id,approve:true,result:"Verified by separate owner."};
        await jobs.execute(owner,id,review,"review-"+i);
        expect(roundState(pair.plan,(await jobs.detail(owner,id)).project,group)).toMatchObject({
          key:i?"c11":"c00",total:"11607/140",complete:true,approved:true
        });
      }
      const detail=await jobs.detail(owner,id,true);
      expect(stamps.size).toBe(12);
      expect(detail.info).toMatchObject({state:"completed",spent:12*139});
      expect(JSON.stringify(detail.project)).not.toContain("1.2345678");
      expect(JSON.stringify(detail.events)).not.toContain("pass.");
    }finally{
      for(const grant of grants)await protocol.revokeToken(owner,grant);
    }
  },150000);
