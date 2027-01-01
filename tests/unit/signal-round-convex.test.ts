// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { convexWorld,localProvider } from "../support/convex-world";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { queue } from "@/domain/cloud/overview";
import { createRunService } from "@/domain/runs/service";
import { studioService } from "@/domain/studio/service";
import { shiftingService } from "@/domain/studio/examples/shifting";
import { assemble } from "@/domain/studio/assemble";
import { search } from "@/domain/studio/recourse/search";
import { pin } from "@/domain/studio/recourse/record";
import { groups } from "@/domain/cloud/signals/protocol";
import { roundState } from "@/domain/cloud/signals/round";

vi.mock("@/lib/admetos/events",async(original)=>({...await original<typeof import("@/lib/admetos/events")>(),drainSoon:vi.fn()}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});

for(const backend of ["fixture","convex"])it.skipIf(backend==="convex"&&process.env.FABRIC1_LOAD!=="local")(
  "binds two independently staffed signal rounds to their own evidence on "+backend,async()=>{
    const {repos,owner,other}=await (backend==="convex"?localProvider():convexWorld());
    const runtime={repos,runs:createRunService(repos),now:Date.now};
    const versions=catalog(runtime), jobs=projects(runtime), studio=studioService(repos);
    const a=assemble(shiftingService());
    const {id:source}=await studio.save(owner,a.book);
    const {expected,inspect}=await pin(a,search(a));
    const spec={source,expected,inspect,hold:.25};
    await expect(versions.signals(other,spec)).rejects.toMatchObject({code:"not_found"});
    const v=await versions.signals(owner,spec);
    const publish=async (id:string)=>{
      const score=await versions.evaluateVersion(owner,id,{trials:128,seed:11});
      await versions.review(owner,id,"publish",score.id);
    };
    await publish(v.id);
    const pair=await versions.combine(owner,{name:"Parallel offices",goal:"Verify the independent plans.",
      wiring:{parts:[{id:"south",version:v.id},{id:"north",version:v.id}]}});
    expect(groups(pair.plan)).toHaveLength(2);
    await publish(pair.id);
    const {id}=await jobs.start(owner,pair.id,"Internal unrelated input.","start");
    async function issue(name:string){
      const grant=await repos.agentTokens.create({workspaceId:owner.workspaceId as Id<"workspaces">,
        name,createdByUserId:owner.userId,tokenHash:"test-"+crypto.randomUUID(),tokenPreview:name,capabilities:["runs:read","runs:write"]});
      return {...owner,actorType:"agent" as const,actorId:grant.id,capabilities:["runs:read","runs:write"]};
    }
    const [collector,controller]=await Promise.all([issue("samples"),issue("controls")]);
    const offers=(who:typeof controller,role:string)=>queue(repos,who,Date.now(),role,4,true,false,undefined,false,[],true);
    expect((await queue(repos,owner,Date.now())).ready).toEqual([]);
    expect((await queue(repos,other,Date.now(),undefined,4,true,false,undefined,false,[],true)).ready).toEqual([]);
    expect((await offers(collector,"Collector")).ready).toMatchObject([{id,roles:["Collector"]}]);
    for(const [r,group] of groups(pair.plan).entries()){
      const capture=r?controller:collector, confirm=r?collector:controller;
      for(const t of [...group.samples,...group.controls]){
        const reading=t.signal.kind==="collect";
        const who=reading?capture:confirm, other=reading?confirm:capture;
        const claim={op:"claim",taskId:t.id,signal:true,readOnly:true};
        const key="lease-"+t.id;
        const first=await jobs.execute(who,id,claim,key);
        const w=first.work!;
        expect(w).toMatchObject({taskId:t.id,input:"",inputs:[]});
        const q=w.signal!;
        expect((await jobs.execute(who,id,claim,key)).replayed).toBe(true);
        expect((await jobs.execute(other,id,claim,"blocked-"+t.id)).work).toBeUndefined();
        const receipt={ticket:q.ticket,evidence:"ref-"+r+"-"+t.id,...(q.kind==="collect"?
          {atMs:q.issuedAt,unit:q.unit,value:r?1.234567:-1.234567}:{key:q.key,exact:q.exact})};
        if(q.kind==="confirm"&&q.posts.length)expect(q.key).toBe(r?"11":"00");
        const report={op:"report",taskId:t.id,attempt:w.attempt,costMicros:23,success:true,result:JSON.stringify(receipt)};
        await expect(jobs.execute(who,id,{...report,result:JSON.stringify({...receipt,ticket:"stale"})},"bad-"+t.id)).rejects.toThrow();
        const results=await Promise.all([0,1].map(()=>jobs.execute(who,id,report,"save-"+t.id)));
        expect(results.map(res=>res.change.type)).toEqual(["completed","completed"]);
        expect((await jobs.execute(who,id,claim,key)).work).toBeUndefined();
      }
      const request={op:"decide",taskId:group.review.id,approve:true,result:"Checked."};
      await expect(jobs.execute(confirm,id,request,"invalid"+r)).rejects.toThrow();
      await jobs.execute(owner,id,request,"review-"+r);
      const p=(await jobs.detail(owner,id)).project;
      expect(roundState(pair.plan,p,group)).toMatchObject({key:r?"c11":"c00",total:"11607/140",complete:true,approved:true});
    }
    const detail=await jobs.detail(owner,id,true);
    expect(detail.info.state).toBe("completed");
    expect(detail.info.spent).toBe(276);
    expect(JSON.stringify(detail.project)).not.toContain("1.234567");
    expect(JSON.stringify(detail.events)).not.toContain("ref-");
    expect((await offers(collector,"Collector")).ready).toEqual([]);
    expect((await offers(controller,"Controller")).ready).toEqual([]);
  },90000);
