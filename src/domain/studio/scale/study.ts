import type {Assembly} from "../assemble";
import {capacity} from "../capacity";
import {fail,join} from "../format";
import {channels,compute as study,type Study,type Row} from "../modes/study";
import type {Installation} from "../modes/compile";
import {add,count,digits,empty,joinTables,plus,type Budget,type Table} from "./fold";
import {invest} from "./budget";
import {coupled,type Route} from "./couple";
import {Tape} from "./tape";
import {diagnose} from "./diagnose";
import {prepare,type Branch,type Plan} from "./plan";

function claims(a:Assembly,list:Installation[],r:Row){
  const values:Record<string,number>={};
  list.forEach(({path,spec},i)=>{
    const c=spec.cases[r.cases[i]];
    spec.basis.forEach((b,j)=>{values[join(path,b.path)]=c.values[j];});
  });
  return capacity(a,values);
}

function kind(row:Row,checked:boolean){
  if(!checked||!row.normal||!row.fine)return "unknown";
  for(const r of [row.normal,row.fine])if(r.misses||r.negative||r.warnings)return "local";
  // Pool misses are repriced using the claims for the whole region.
  return "usable";
}

function leaf(s:Study,b:Branch,allClaims:number[][],p:Plan,budget:Budget,checked:boolean,route?:Route,tape?:Tape){
  const free=empty(b.total);
  const signals=channels(s).map(t=>({...t,x:p.request.observed?.[join(b.path,t.path)]}))
    .filter(t=>t.x!==undefined);
  for(const [i,r] of s.rows.entries()){
    if(!signals.every(({i:j,index,tolerance:d,x})=>{
      const u=s.list[j].spec.cases[r.cases[j]].values[index];
      return x!>=u-d&&x!<=u+d;
    }))continue;
    const q=route?route(r.cases):free;
    if(!q)continue;
    const first=BigInt(r.id);
    const hit=tape?{n:1n,first,link:tape.input(b,r.cases,first)}:{n:1n,first};
    q.all=plus(q.all,hit);
    const bucket=kind(r,checked);
    q[bucket]=plus(q[bucket],hit);
    if(bucket==="usable")add(q,allClaims[i],hit,budget);
  }
  return free;
}

function summary(b:Branch,t:Table,limits:number[]){
  const c=count(t,limits);
  return {path:b.path,name:b.name,id:b.id,model:b.factor??null,children:b.children.length,
    total:String(t.width),selected:String(t.all.n),unknown:digits(t.unknown),local:digits(t.local),
    eligible:String(t.usable.n),fit:digits(c.fits),held:digits(c.held),states:t.buckets.size,
    exclusive:b.exclusive,own:b.amount,peak:t.usable.n?c.maximum:null};
}

export type Summary=ReturnType<typeof summary>;

// Only for the local, unfiltered grids of immutable library examples. A
// policy never gets the enclosing request, price changes or observations.
export type LocalTables=(model:Assembly,run:()=>Study)=>Study;

function projection(p:Plan,progress?: (done:number,total:number)=>void,tables?:LocalTables){
  let done=0;
  const runtime:{engine:"pion-wasm"|"typescript"|"none"}={engine:"none"};
  const tape=p.request.trace?new Tape(p.root):undefined;
  const sources=p.catalog.map(({a,count})=>{
    const run=()=>study(a,{readings:[]},n=>progress?.(done+n,p.quote.replays));
    const s=tables?tables(a,run):run();
    if(!s.summary.complete||s.rows.length!==count)fail("A local table is incomplete.");
    done+=count;
    const allClaims=s.rows.map(row=>{
      if(!row.normal||!row.fine)return [];
      const result=claims(a,s.list,row);
      if(result.length)runtime.engine=result[0].engine;
      if(result.filter(r=>!r.fits).length!==row.normal.capacity||row.normal.capacity!==row.fine.capacity)
        fail("The installed pool claims changed during the trial.");
      return result.map(r=>r.peak);
    });
    return {s,allClaims};
  });
  // Every successful evaluation of a block has the same declared tests.
  // A fixed block can contribute no tests if another one supplies them.
  const checked=sources.some(({s})=>s.rows.some(r=>!!r.normal?.tests&&!!r.fine?.tests));
  const groups:Summary[]=[];
  const positions:{b:Branch;t:Table}[]=[];
  const budget={pairs:0,stored:0};
  const limits=p.pools.map(r=>p.request.limits?.[r.id]??r.limit);
  function visit(b:Branch,t:Table){
    if(t.width!==b.total)fail("Inconsistent combination indexing.");
    if(p.request.budget!==undefined)positions.push({b,t});
    groups.push(summary(b,t,limits));
  }
  function collect(b:Branch,route?:Route){
    const src=sources[b.factor!];
    return leaf(src.s,b,src.allClaims,p,budget,checked,route,tape);
  }
  function fold(b:Branch):Table{
    const t=b.factor===undefined?joinTables(b.children.map(fold),b.amount,b.exclusive,budget):collect(b);
    visit(b,t);
    return t;
  }
  const linked=p.rules?coupled(p.rules,p.root,budget,collect,visit):undefined;
  const table=linked?.table??fold(p.root);
  if(!p.quote.observed&&BigInt(linked?.coupling.before??table.all.n)!==p.root.total)fail("Incomplete combination coverage.");
  return {groups,limits,engine:runtime.engine,table,budget,positions,tape,coupling:linked?.coupling};
}

export function compute(a:Assembly,raw:unknown={},progress?:(done:number,total:number)=>void,tables?:LocalTables){
  const p=prepare(a,raw);
  const {groups,limits,engine,table,budget,positions,coupling,tape}=projection(p,progress,tables);
  const investment=invest(table,p);
  if(investment){
    limits.splice(0,limits.length,...investment.selected.limits);
    for(const [i,{b,t}] of positions.entries())groups[i]=summary(b,t,limits);
  }
  const active=count(table,p.pools.map(r=>r.limit));
  const simulated=count(table,limits);
  const changed=p.pools.some((v,i)=>v.limit!==limits[i]);
  const root=groups[groups.length-1];
  const result=!table.all.n?"outside":table.unknown.n?"unresolved":table.local.n||simulated.held.n?"hold":"within";
  const pools=p.pools.map((v,i)=>({...v,proposed:limits[i],
    peak:table.usable.n?simulated.maximum[i]:null,excess:String(simulated.excess[i]),only:String(simulated.single[i])}));
  const buckets=[...table.buckets.values()].map(b=>({...digits(b),values:b.values,
    fits:b.values.every((v,i)=>v<=limits[i])}));
  buckets.sort((a,b)=>{
    for(let j=0;j<a.values.length;j++)if(a.values[j]!==b.values[j])return a.values[j]-b.values[j];
    return 0;
  });
  return {request:p.request,quote:p.quote,engine,joins:budget.pairs,changed,result,root,
    baseline:digits(active.fits),delta:String(simulated.fits.n-active.fits.n),
    ...(tape&&p.request.trace?{trace:diagnose(p,tape,table,limits,p.request.trace)}:{}),
    ...(coupling?{coupling}:{}),...(investment?{investment}:{}),pools,signals:p.signals,groups,buckets,models:p.catalog.map(({paths,work,count})=>({paths,work,count}))};
}
export type Scale=ReturnType<typeof compute>;
