import {z} from "zod";
import type {AppContext,RepositorySet} from "@/lib/repositories/contracts";
import {invalid,parse} from "@/domain/cloud/plan";
import {assemble} from "../assemble";
import {studioService,releaseKey} from "../service";
import {economy,sweepKey} from "./plan";
import {sweepService} from "./service";
import {pageRows} from "./types";

const raw=z.record(z.string(),z.unknown());
export const querySchema=z.strictObject({
  view:z.enum(["quote","status","history","leaderboard","shortlist","frontier","groups","rank"]),
  rank:z.string().regex(/^(0|[1-9][0-9]{0,71})$/).optional(),condition:z.number().int().min(0).max(31).optional(),
  request:raw.optional(),release:releaseKey.optional(),id:sweepKey.optional(),
  offset:z.number().int().min(0).max(4096).optional(),limit:z.number().int().min(1).max(20).optional()
});
export async function inspectSweep(repos:RepositorySet,ctx:AppContext,args:unknown) {
  const {view,release,request,id,offset,limit,rank,condition}=parse(querySchema,args);
  const service=sweepService(repos);
  if(view!=="rank"&&(rank!==undefined||condition!==undefined))invalid("Use view rank to review one condition.");
  if(view==="quote"){
    if(!release||!request||id||offset!==undefined||limit!==undefined)invalid("Quote a saved release and a search request.");
    const p=await service.plan(ctx,release,request);
    const a=assemble((await studioService(repos).version(ctx,release)).book);
    return {...p.quote,economy:economy(a,p)};
  }
  if(request)invalid("Only a quote takes request.");
  const start=offset??0,count=limit??8;
  if(view==="history"){
    if(id)invalid("Filter recent searches by release.");
    const records=await service.history(ctx,release);
    return {recent:records.slice(start,start+count).map(({quote,state,rev,decision,final})=>({
      id:quote.id,release:quote.release,designs:quote.designs,state,rev,rank:decision?.rank,study:final?.study
    })),available:records.length};
  }
  if(!id||release)invalid("Select one search by id.");
  if(view==="rank"){
    if(!rank)invalid("Choose a measured rank.");
    return service.rank(ctx,id,rank,condition??0,start,count);
  }
  if(view==="status"||view==="groups"){
    const {quote,state,rev,done,busy,ready,held,attempts,retryAt,checking,decision,final}=await service.status(ctx,id);
    if(view==="groups"){
      const labels=Array.from({length:quote.parts},(_,i)=>done.includes(i)?"done":ready.includes(i)?"ready":busy.includes(i)?"busy":"held");
      return {id,rev,state,parts:quote.parts,start,labels:labels.slice(start,start+count)};
    }
    return {id,release:quote.release,state,rev,parts:quote.parts,designs:quote.designs,done:done.length,busy:busy.length,
      held:held.length,attempts,ready:ready.slice(start,start+count),available:ready.length,retryAt,checking,decision,final};
  }
  return pageRows(await service.verified(ctx,id),view,start,count);
}
