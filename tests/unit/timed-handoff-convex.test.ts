// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { convexWorld,localProvider } from "../support/convex-world";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { queue } from "@/domain/cloud/overview";
import { createRunService } from "@/domain/runs/service";
import { studioService } from "@/domain/studio/service";
import { shiftTransfer } from "@/domain/studio/examples/shift-transfer";
import { checkTransition } from "@/domain/studio/transitions/agent";
import { assemble } from "@/domain/studio/assemble";
import { groups } from "@/domain/cloud/timed/protocol";
import { historyFor } from "@/domain/cloud/timed/ledger";

vi.mock("@/lib/admetos/events",async(original)=>({...await original<typeof import("@/lib/admetos/events")>(),drainSoon:vi.fn()}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});

for(const backend of ["fixture","convex"])it.skipIf(backend==="convex"&&process.env.FABRIC1_LOAD!=="local")(
  "separates handoff histories in a system of two multi-observer projects on "+backend,async()=>{
    const {repos,owner,other}=await (backend==="convex"?localProvider():convexWorld());
    const runtime={repos,runs:createRunService(repos),now:Date.now};
    const versions=catalog(runtime), jobs=projects(runtime), studio=studioService(repos);
    const a=assemble(shiftTransfer()),{id:source}=await studio.save(owner,a.book);
    const rule={bound:0,agents:2,workers:{"east.moved":2},before:[["east.moved","west.moved"]]};
    const base={show:"timed",preset:"transfer",rule};
    const q=await checkTransition(a,{...base,timing:{}});
    if(!("digest" in q))throw Error("Missing evidence.");
    const spec={source,preset:"transfer",rule,expected:q.digest};
    await expect(versions.timed(other,spec)).rejects.toMatchObject({code:"not_found"});
    const v=await versions.timed(owner,spec);
    const publish=async (id:string)=>{
      const score=await versions.evaluateVersion(owner,id,{trials:128,seed:11});
      await versions.review(owner,id,"publish",score.id);
    };
    await publish(v.id);
    const pair=await versions.combine(owner,{name:"Parallel offices",goal:"Verify the independent plans.",
      wiring:{parts:[{id:"south",version:v.id},{id:"north",version:v.id}]}});
    expect(groups(pair.plan)).toHaveLength(2);
    const publishParent=async()=>{
      await publish(pair.id);
      const upper=await versions.combine(owner,{name:"Regional utility",goal:"Maintain the shared provision.",
        wiring:{parts:[{id:"offices",version:pair.id}]}});
      await publish(upper.id);
      return upper;
    };
    const parent=await publishParent();
    const {id}=await jobs.start(owner,parent.id,"Private context","start");
    async function issue(name:string){
      const grant=await repos.agentTokens.create({workspaceId:owner.workspaceId as Id<"workspaces">,
        name,createdByUserId:owner.userId,tokenHash:"test-"+crypto.randomUUID(),tokenPreview:name,capabilities:["runs:read","runs:write"]});
      return {...owner,actorType:"agent" as const,actorId:grant.id,capabilities:["runs:read","runs:write"]};
    }
    const [first,second]=await Promise.all([issue("primary"),issue("independent")]);
    const observers=[first,second];
    const available=(who:typeof first)=>queue(repos,who,Date.now(),"Handoff observer",8,true,false,undefined,false,[],false,true);
    expect((await queue(repos,owner,Date.now())).ready).toEqual([]);
    expect((await available(first)).ready).toMatchObject([{id,roles:["Handoff observer"]}]);
    const copies=groups(parent.plan);
    const version=parent.id;
    for(const [location,group] of copies.entries()){
      for(const [r,s] of group.stages.entries()){
        const review=group.review.id;
        for(const [j,member] of s.members.entries()){
          const who=observers[j];
          const key="lease-"+member.id;
          const request={op:"claim",timed:true,taskId:member.id,role:"Handoff observer",readOnly:true,
            timedGuard:{version,expected:q.digest,review,attempt:1,cap:5000}};
          expect((await jobs.execute(who,id,{...request,timedGuard:{...request.timedGuard,review:copies[1-location].review.id}},
            "foreign-"+member.id)).work).toBeUndefined();
          if(j)expect((await jobs.execute(first,id,request,"same-"+member.id)).work).toBeUndefined();
          const {work}=await jobs.execute(who,id,request,key);
          expect(work).toMatchObject({taskId:member.id,input:"",inputs:[],timed:{review,round:r+1,seat:j+1,issued:r?4+2*location:0}});
          expect((await jobs.execute(who,id,request,key)).replayed).toBe(true);
          const {ticket,value,issued,unit}=work!.timed!;
          const evidence="timed-proof-"+member.id;
          const result=JSON.stringify({ticket,issued,value,unit,evidence,arrived:issued+(r?1:location?3:1)});
          const report={op:"report",attempt:1,taskId:member.id,success:true,costMicros:3,result};
          await expect(jobs.execute(observers[1-j],id,report,"wrong-"+member.id)).rejects.toThrow();
          const ref="reported-"+member.id;
          await jobs.execute(who,id,report,ref);
          expect((await jobs.execute(who,id,report,ref)).replayed).toBe(true);
          expect((await jobs.execute(who,id,request,key)).work).toBeUndefined();
        }
        const record={evidence:"timed-proof-"+s.review.id,reading:4,unit:group.program.bound.unit,
          checked:r?8:2+2*location,...(r&&{handoff:{value:56,unit:group.program.handoff!.unit}})};
        const cmd={op:"decide",taskId:s.review.id,approve:true,result:JSON.stringify(record)};
        await expect(jobs.execute(first,id,cmd,"invalid-"+s.review.id)).rejects.toThrow();
        await jobs.execute(owner,id,cmd,"human-"+s.review.id);
      }
      const data=(await jobs.detail(owner,id)).project;
      const history=historyFor(parent.plan,data,group.review.id);
      const finished=await checkTransition(a,{...base,timing:{show:"follow",expected:q.digest,history}});
      expect(finished).toMatchObject({status:"complete",external_action_authorized:false});
      expect(history.completed[1].issued).toBe(location?6:4);
      if(!location)expect(historyFor(parent.plan,data,copies[1].review.id).completed).toEqual([]);
    }
    const detail=await jobs.detail(owner,id,true);
    expect(detail.info).toMatchObject({state:"completed",spent:18,total:10});
    expect(JSON.stringify(detail.events)).not.toContain("timed-proof-");
    expect((await available(first)).ready).toEqual([]);
  },90000);
