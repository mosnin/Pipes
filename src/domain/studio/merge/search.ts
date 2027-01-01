import type {Assembly} from "../assemble";
import {fail,ModelError} from "../format";
import {canonicalJson,sha256Hex} from "../../runs/version";
import {budgets,changesInUse,type Review} from "./review";
import {compareLanguage,type Four} from "./language";
import {compareSamples,type Replays} from "./samples";
import {reconcile,type Picks} from "./reconcile";
import {defaultMenu,masks,proposal,readMenu,selected,summarize,type Menu,type Trial} from "./alternatives";

type Sources=[Assembly,Assembly,Assembly];
export const SEARCH_LIMITS={
  // Budgets for all additional comparisons in one request. The original
  // four-version review has its own scope and is always reused.
  projections:256,bytes:10_000_000,parts:120_000,
  evaluations:12_000_000,states:54_000,transitions:600_000,work:16_000_000
} as const;
type Budget={-readonly [K in keyof typeof SEARCH_LIMITS]:number};
export type Choice={mask:number;cost:number};
type SourceReport=NonNullable<Review["outcome"]>;
type Evidence=Partial<Pick<SourceReport,"pools"|"controls"|"replay"|"language">>;

function assess(menu:Menu,choice:Choice,data:Evidence,limited=false):Trial{
  const {pools,controls,language,replay}=data;
  const t:Trial={...choice,failed:[],unknown:[],...(limited?{bounded:true}:{})};
  const grids=replay?.grids??[];
  for(const c of menu.checks){
    let known=false,bad=false;
    if(c==="capacity"&&pools){
      t.over=pools.filter(x=>x.entries[3]&&x.entries[3].margin<0).length;
      bad=t.over>0;
      known=pools.length>0&&pools.every(x=>x.comparable);
    }
    if(c==="settings"&&controls){
      bad=controls.some(x=>x.relation!=="same"&&x.relation!=="preserved");
      known=true;
    }
    if(c==="events"&&language){
      t.examples=language.witnesses.length;
      bad=t.examples>0;
      known=language.closed;
    }
    if(c==="signals"&&grids.length){
      t.samples=grids.reduce((n,g)=>n+g.differences,0);
      bad=t.samples>0;
      known=grids.length===2&&!grids.some(g=>g.incompatible);
    }
    if(c==="targets"&&grids.length){
      // Keep the base targets even if a variant deletes or weakens one.
      const faults=grids.map(g=>{
        const wrong=g.measures.filter(m=>!m.retained[3]||m.passes[3]===false||
          m.relation!=="same"&&m.relation!=="preserved").length;
        const active=g.checked[3];
        return Math.max(wrong,active.tested-active.passed+active.negative);
      });
      t.misses=Math.max(...faults);
      bad=t.misses>0;
      known=grids.length===2&&!grids.some(g=>g.measures.some(m=>m.values[3]===null));
    }
    if(bad)t.failed.push(c);
    else if(!known)t.unknown.push(c);
  }
  return t;
}

/** Withdraw the same requested fields from each independent branch.
 * Compare the resulting requests with the actual combined candidate
 * that the ordinary review would create by picking base on those rows.
 * A projected branch must itself be a well-formed system. */
export function projected(inputs:Sources,picks:Picks,menu:Menu,mask:number){
  const drop=proposal(menu.groups,mask,{});
  const combined=reconcile(...inputs,{...picks,...drop});
  const assemble=(change:ReturnType<typeof reconcile>)=>{
    if(!change.candidate)return fail(change.error??"Resolve all field choices first.");
    return change.candidate;
  };
  const target=assemble(combined);
  const left=assemble(reconcile(...inputs,drop,"left"));
  const right=assemble(reconcile(...inputs,drop,"right"));
  return [inputs[0],left,right,target] as Four<Assembly>;
}

function numerical(models:Four<Assembly>,available:Budget,scenario?:string):Replays|undefined{
  const required=models.reduce((n,a)=>n+a.work,0)*3;
  if(required>available.evaluations)return;
  // Charge before running even if the simulator rejects the input.
  available.evaluations-=required;
  return compareSamples(models,scenario);
}

function inspect(models:Four<Assembly>,menu:Menu,choice:Choice,room:Budget,scenario?:string){
  const evidence:Evidence={};
  let limited=false;
  if(menu.checks.includes("capacity"))evidence.pools=budgets(models);
  if(menu.checks.includes("settings"))evidence.controls=changesInUse(models);
  if(menu.checks.includes("events")){
    if(room.states>0&&room.transitions>0&&room.work>0){
      const lang=compareLanguage(models,{states:room.states,transitions:room.transitions,work:room.work});
      evidence.language=lang;
      if(lang){
        room.states-=lang.states;room.transitions-=lang.transitions;room.work-=lang.work;
        if(!lang.closed)limited=true;
      }
    }else limited=true;
  }
  if(menu.checks.includes("signals")||menu.checks.includes("targets")){
    evidence.replay=numerical(models,room,scenario);
    if(!evidence.replay)limited=true;
  }
  return assess(menu,choice,evidence,limited);
}

export async function explore(inputs:Sources,review:Review,request?:unknown,limits:Partial<Budget>={}){
  const r=review.outcome;
  if(!r)return fail("Resolve every conflict and validate the combined version before testing alternatives.");
  const menu=readMenu(request??defaultMenu(review.rows,r),review.rows,r);
  const room:Budget={...SEARCH_LIMITS};
  for(const key of Object.keys(room) as (keyof Budget)[]){
    const n=limits[key];
    if(n!==undefined&&Number.isSafeInteger(n)&&n>=0)room[key]=Math.min(n,room[key]);
  }
  const allowance={...room};
  const bytes=inputs.reduce((n,a)=>n+new TextEncoder().encode(canonicalJson(a.book)).length,0);
  const parts=inputs.reduce((n,a)=>n+a.scopes.size+a.variables.size+a.goals.length+a.wires.length+1,0);
  const trials=masks(menu.groups).map(choice=>{
    if(!choice.mask)return assess(menu,choice,r);
    if(room.projections<1||room.bytes<bytes||room.parts<parts)
      return assess(menu,choice,{},true);
    room.projections--;room.bytes-=bytes;room.parts-=parts;
    let models:Four<Assembly>;
    try{models=projected(inputs,r.picks,menu,choice.mask);}
    catch(err){
      if(!(err instanceof ModelError))throw err;
      return {...choice,failed:[],unknown:[],invalid:err.message.slice(0,380)} as Trial;
    }
    try{return inspect(models,menu,choice,room,r.scenario);}
    catch(err){
      if(!(err instanceof ModelError))throw err;
      // A failed calculation cannot disqualify an otherwise valid option.
      return assess(menu,choice,{});
    }
  });
  const study={version:"fabric1.withdrawals.v1",review:r.expected,menu,trials,allowance,room,
    ...summarize(menu,trials)};
  const reference="fw_"+await sha256Hex(canonicalJson(study));
  return {...study,reference};
}
export type Study=Awaited<ReturnType<typeof explore>>;

export function decision(report:Study,mask:number,original:Picks){
  if(!report.options.some(t=>t.mask===mask))return fail("Choose a listed alternative from this search.");
  const {groups}=report.menu;
  return {mask,withdraw:selected(groups,mask),picks:proposal(groups,mask,original)};
}
