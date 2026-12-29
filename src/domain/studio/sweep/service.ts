import {z} from "zod";
import {claimWindow} from "./claims";
import type {GroupHead,ScreenHead} from "./read";
import {objectUrn,type Link,type RecordChange} from "@/lib/admetos/events-contract";
import type {AppContext,RepositorySet} from "@/lib/repositories/contracts";
import {absent,authorize,conflict,read,record} from "@/domain/cloud/catalog";
import {SWEEP_KIND as SEARCH,PART_KIND as PART} from "@/domain/cloud/design-access";
import {invalid,parse} from "@/domain/cloud/plan";
import {recent} from "@/domain/cloud/window";
import {canonicalJson} from "@/domain/runs/version";
import {assemble} from "../assemble";
import {example} from "../examples";
import {regionsSweep} from "../examples/regions";
import {craneSweep} from "../examples/crane-sweep";
import {subjectId} from "../ledger";
import {releaseId} from "../release";
import {asRequestError,releaseKey,studioService} from "../service";
import {batch,digest,MAX_PARTS,price,screeningOnly,sweepKey,SWEEP,type Plan} from "./plan";
import {readings,reviewRank} from "./review";
import {combine,checkReplay,finalRequest,screen,type Piece} from "./reduce";
import {commandSchema,decisionView,header,LEASE_MS,MAX_ATTEMPTS,progress,taskSchema,
  type Acceptance,type Campaign,type Lease,type Status} from "./types";

const partId=async(parent:string,part:number)=>"sg_"+await digest([parent,part]);
const preset=z.strictObject({preset:z.enum(["crane","regions"])});
const stale=()=>conflict("Another operation changed the search. Refresh its status.");
const edit=(ctx:AppContext)=>authorize(ctx,"workflows.edit","systems:design");
// Fresh checks on users as well as agents, inside the same transaction as
// the lease or decision. Simulation never dispatches an external action.
function actor({workspaceId,userId,actorType,actorId,mcpTool}:AppContext){
  return {workspaceId,userId,actorType,actorId,...(mcpTool?{mcpTool}:{})};
}
function authority(ctx:AppContext){
  return {dispatch:{...actor(ctx),requiresOpen:false}};
}
function accepted(id:string,l:GroupHead,replayed=false):Acceptance{
  return {id,part:l.part,state:"accepted",receipt:l.receipt!.id,attempts:l.total,...(replayed?{replayed:true}:{})};
}
export function sweepService(repos:RepositorySet,now=Date.now,claims=claimWindow){
  const api=studioService(repos);
  async function plan(ctx:AppContext,release:string,request:unknown):Promise<Plan>{
    authorize(ctx);
    const original=await api.version(ctx,parse(releaseKey,release));
    try{
      if(request && typeof request==="object" && Object.hasOwn(request,"preset")){
        const name=parse(preset,request).preset;
        if(original.id!==await releaseId(assemble(example(name)).book))
          invalid("Use the original "+name+" example with that preset.");
        request=name==="crane"?craneSweep:regionsSweep;
      }
      return await price(assemble(original.book),request,ctx.workspaceId);
    }catch(e){return asRequestError(e);}
  }
  async function load(ctx:AppContext,id:string){
    authorize(ctx);
    const c=await read<Campaign>(repos,ctx,SEARCH,parse(sweepKey,id));
    if(c.plan.quote.id!==id)throw absent();
    if(c.plan.quote.engine!==SWEEP)throw conflict("Refresh the search with the current engine.");
    return c;
  }
  async function leases(ctx:AppContext,id:string){
    return (await recent<Lease>(repos,ctx,PART,MAX_PARTS,id)).map(r=>r.data);
  }
  async function screening(ctx:AppContext,id:string){
    return screeningOnly((await load(ctx,id)).plan);
  }
  async function history(ctx:AppContext,release?:string){
    authorize(ctx);
    const key=release&&await subjectId(ctx.workspaceId,parse(releaseKey,release));
    return (await recent<Campaign>(repos,ctx,SEARCH,20,key)).map(r=>header(r.data));
  }
  async function status(ctx:AppContext,id:string):Promise<Status>{
    const c=await load(ctx,id);
    const parts=await leases(ctx,id);
    const observed=now();
    return {...header(c),...progress(c,parts,observed),observed};
  }
  async function result(ctx:AppContext,c:Campaign){
    const {plan:p}=c;
    const original=await api.version(ctx,p.quote.release);
    const parts=await leases(ctx,p.quote.id);
    const pieces=parts.flatMap(l=>l.receipt?[l.receipt]:[]);
    if(pieces.length!==p.quote.parts)throw conflict("Wait for every group before freezing.");
    try{
      const a=assemble(original.book);
      const report=await combine(a,p,pieces);
      if(c.decision && canonicalJson(decisionView(report))!==canonicalJson(c.decision))throw stale();
      return {a,report};
    }catch(e){return asRequestError(e);}
  }
  async function verified(ctx:AppContext,id:string){
    const c=await load(ctx,id);
    if(!c.decision)throw conflict("Freeze the completed groups first.");
    return (await result(ctx,c)).report;
  }

  async function rank(ctx:AppContext,id:string,rank:string,condition:number,start:number,count:number){
    const c=await load(ctx,id);
    if(!c.decision)throw conflict("Freeze the completed groups first.");
    const {report,a}=await result(ctx,c);
    const row=report.rows.find(r=>r.rank===rank)??invalid("Use a measured rank.");
    try{
      const review=await reviewRank(a,c.plan,row);
      const {cells,...summary}=readings(a,review,condition);
      const page=cells.map((v,i)=>({...v,reading:i})).sort((x,y)=>Number(y.failed)-Number(x.failed));
      const total=page.length;
      return {rank,trace:row.trace,passed:row.passed,settings:review.candidate.settings,
        choices:review.candidate.architecture!.choices,conditions:c.plan.request.study.design.length,...summary,
        readings:page.slice(start,start+count),total,...(start+count<total?{next:start+count}:{})};
    }catch(e){return asRequestError(e);}
  }

  async function save(ctx:AppContext,c:Campaign,expectedRev:number){
    const {workspaceId}=ctx,{rev,state,plan:{quote:q}}=c;
    const refId=await subjectId(workspaceId,q.release);
    const links:Link[]=[{rel:"result_of",urn:objectUrn("assembly",refId)}];
    if(c.final)links.push({rel:"about",urn:objectUrn("experiment",c.final.study)});
    const change:RecordChange={
      change:"sweep.changed",kind:"sweep",id:q.id,at:c.updated,version:rev,links,
      card:{is:"run",title:"Design search",state:state==="finished"?"succeeded":state==="paused"?"queued":"running"},
      data:{state,rev,designs:q.designs,groups:q.parts,runLimit:q.runs,
        ...(c.decision?{passing:c.decision.passing,invalid:c.decision.invalid}:{}),
        ...(c.final?{confirmed:c.final.confirmed,reserved:c.final.reserved}:{})}
    };
    const saved=await repos.documents.commit({
      ...authority(ctx),
      put:{kind:SEARCH,id:q.id,workspaceId,refId,expectedRev,data:c},events:[change]
    });
    if(!saved.ok){
      const actual=await load(ctx,q.id);
      if(expectedRev===-1)return header(actual);
      if(actual.rev===rev && actual.state===state && state!=="checking")return header(actual);
      throw stale();
    }
    await record(repos,ctx,"sweep",q.id,"sweep.changed");
    return header(c);
  }

  /** Claim, compute and publish on the server. A request may select one
   * group, never a model, a rank, a score or an arbitrary result. */
  async function work(ctx:AppContext,input:unknown):Promise<Acceptance>{
    edit(ctx);
    const {id,part}=parse(taskSchema,input);
    authorize(ctx);
    const key=await partId(id,part),{workspaceId}=ctx;
    const get=async()=>{
      const head=await repos.documents.screenStatus({actor:actor(ctx),id,key,part,readAt:Date.now()});
      if(!head)throw absent();
      if(head.engine!==SWEEP)throw conflict("Refresh the search with the current engine.");
      if(part>=head.parts)invalid("Choose a group inside the search.");
      return head;
    };
    function observed({lease,rev,state}:ScreenHead,at:number):Acceptance|undefined{
      if(lease?.receipt)return accepted(id,lease,true);
      if(state==="running"&&lease?.epoch===rev&&lease.expires>at)
        return {id,part,state:"busy",attempts:lease.total,retryAt:lease.expires};
    }
    const c=await get();
    const existing=observed(c,now());
    if(existing)return existing;
    if(c.state!=="running")throw conflict("This search is not taking work.");
    const turn=claims.enter({workspaceId,id,rev:c.rev,part});
    if(!turn.first){
      await turn.settled;
      let known=false;
      try{
        const result=observed(await get(),now());
        if(!result)throw stale();
        known=true;
        return result;
      }finally{claims.observe(known);}
    }
    const location={kind:PART,id:key,refId:id,workspaceId};
    let claim:Lease;
    let guard:{kind:string;id:string;expectedRev:number;notAfter:number};
    try{
      const previous=c.lease;
      const at=now(),same=previous?.epoch===c.rev;
      if(same&&previous.attempt>=MAX_ATTEMPTS)
        throw conflict("Review repeated expirations before pausing and resuming the search.");
      const expectedRev=previous?.rev??-1;
      claim={part,rev:expectedRev+1,epoch:c.rev,expires:at+LEASE_MS,
        attempt:(same?previous.attempt:0)+1,total:(previous?.total??0)+1};
      guard={kind:SEARCH,id,expectedRev:c.rev,notAfter:claim.expires};
      turn.begin();
      const acquired=await repos.documents.commit({
        ...authority(ctx),guard,put:{...location,expectedRev,data:claim}
      });
      if(!acquired.ok){
        const winner=observed(await get(),now());
        if(winner)return winner;
        throw stale();
      }
    }finally{
      turn.close();
    }
    // Only a successful claimant needs the model or the study.
    const latest=await load(ctx,id);
    if(latest.rev!==c.rev||latest.state!=="running"||now()>=claim.expires)throw stale();
    const p=latest.plan;
    const source=await api.version(ctx,p.quote.release);
    let piece:Piece;
    try{piece=await screen(assemble(source.book),screeningOnly(p),part);}
    catch(e){return asRequestError(e);}
    const done={...claim,rev:claim.rev+1,receipt:piece};
    const committed=await repos.documents.commit({
      ...authority(ctx),guard,put:{...location,expectedRev:claim.rev,data:done},
      events:[{
        change:"sweep.screened",kind:"sweep",id,at:now(),version:part,
        links:[{rel:"result_of",urn:objectUrn("assembly",await subjectId(workspaceId,source.id))}],
        card:{is:"run",title:"Design search",state:"running"},
        data:{part,groups:p.quote.parts,attempts:done.total,designs:batch(p,part).length,
          simulations:piece.rows.length*2*p.request.study.design.length}
      }]
    });
    if(!committed.ok){
      const {lease:other}=await get();
      if(other?.receipt)return accepted(id,other,true);
      throw conflict("The lease expired or the search changed. Refresh before retrying.");
    }
    await record(repos,ctx,"sweep",id,"sweep.screened");
    return accepted(id,done);
  }

  async function command(ctx:AppContext,release:string,value:unknown){
    edit(ctx);
    const cmd=parse(commandSchema,value);
    if(cmd.op==="start"){
      const p=await plan(ctx,release,cmd.request);
      if(p.quote.id!==cmd.expected)throw conflict("The plan changed. Review its price again.");
      const at=now();
      return save(ctx,{rev:0,plan:p,state:"running",created:at,updated:at},-1);
    }
    const c=await load(ctx,cmd.id);
    if(c.plan.quote.release!==release)throw absent();
    const next={...c,rev:c.rev+1,updated:now()};
    if(cmd.op==="confirm"){
      if(!c.decision||c.decision.id!==cmd.decision)throw conflict("Use the frozen decision fingerprint.");
      if(c.state==="finished")return header(c);
      if(c.rev!==cmd.rev || !(c.state==="frozen" || (c.state==="checking" && c.checking!.expires<=now())))
        throw stale();
      const {a,report}=await result(ctx,c);
      const checking={attempt:(c.checking?.attempt??0)+1,expires:now()+LEASE_MS};
      const lock={...next,checking,state:"checking" as const};
      await save(ctx,lock,c.rev);
      let final;
      try{
        const spec=await finalRequest(a,c.plan,report);
        const guard={kind:SEARCH,id:cmd.id,expectedRev:lock.rev,notAfter:checking.expires};
        const saved=await api.run(ctx,release,spec,undefined,guard);
        await checkReplay(saved.study,report);
        final={study:saved.id,confirmed:saved.confirmed,safe:saved.safe,improved:saved.improved,
          reserved:saved.study.spec.validation.length};
      }catch(e){return asRequestError(e);}
      if(now()>=checking.expires)throw stale();
      return save(ctx,{...c,final,state:"finished",rev:lock.rev+1,updated:now()},lock.rev);
    }
    if(c.rev===cmd.rev+1 && ((cmd.op==="pause"&&c.state==="paused")||
      (cmd.op==="resume"&&c.state==="running")||(cmd.op==="freeze"&&c.state==="frozen")))return header(c);
    if(c.rev!==cmd.rev)throw stale();
    if(cmd.op==="pause"&&c.state==="running")return save(ctx,{...next,state:"paused"},c.rev);
    if(cmd.op==="resume"&&c.state==="paused")return save(ctx,{...next,state:"running"},c.rev);
    if(cmd.op==="freeze"&&c.state==="running"){
      const {report}=await result(ctx,c);
      return save(ctx,{...next,state:"frozen",updated:now(),decision:decisionView(report)},c.rev);
    }
    throw stale();
  }
  return {plan,command,status,history,work,verified,screening,rank};
}
