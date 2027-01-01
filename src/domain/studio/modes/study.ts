import {z} from "zod";
import type {Assembly} from "../assemble";
import {evaluate,unitOf,type Result} from "../evaluate";
import {BOUNDS,fail,join,within} from "../format";
import {summarize,type Check} from "../wiring/study";
import {install,resolve,type Installation} from "./compile";

export const index=z.string().regex(/^(0|[1-9][0-9]{0,24})$/);
export const request=z.strictObject({
  start:index.default("0"),
  limit:z.number().int().min(1).max(128).default(128),
  readings:z.array(z.number().int().min(0).max(BOUNDS.measures-1)).max(8).optional()
});
export type Request=z.input<typeof request>;
export type Status="pass"|"miss"|"invalid"|"unchecked";
export type Row={
  id:string;cases:number[];status:Status;normal?:Check;fine?:Check;
  data:[number,number][];checks:number;misses:number;
  localFailures:number[];otherFailures:number;issue?:string;definitions?:number;
};
export type Decision=Row&{
  confidence:"clear"|"conditional"|"blocked"|"partial";
  conflicts:string[];alternative?:string;
};

function digits(order:bigint,list:Installation[]){
  const result=new Array<number>(list.length);
  for(let i=list.length-1;i>=0;i--){
    const radix=BigInt(list[i].spec.cases.length);
    result[i]=Number(order%radix);
    order/=radix;
  }
  return result;
}

export function plan(a:Assembly,input:unknown){
  const parsed=request.safeParse(input);
  if(!parsed.success)fail("Choose a decimal starting index, up to 128 trials and at most eight measurements.");
  const q=parsed.data;
  const list=resolve(a);
  if(!list.length)fail("No startup plans. Save a plan in Wiring or start with Twin cooling yards.");
  const ids=q.readings??a.goals.map((g,i)=>({i,level:g.scope?g.scope.split(".").length:0}))
    .sort((a,b)=>a.level-b.level).slice(0,8).map(t=>t.i);
  if(new Set(ids).size!==ids.length||ids.some(i=>!a.goals[i]))fail("Choose distinct measurements in this system.");
  const readings=ids.map(i=>{
    const r=a.goals[i];
    return {index:i,name:r.name,scope:r.scope,path:r.variable,reading:r.reading,unit:unitOf(a,r.variable),
      ...(r.min===undefined?{}:{min:r.min}),...(r.max===undefined?{}:{max:r.max})};
  });
  const total=list.reduce((v,r)=>v*BigInt(r.spec.cases.length),1n);
  const first=BigInt(q.start);
  if(first>=total)fail("Choose an index within this combination space.");
  const samples=Math.round((a.book.time.stop-a.book.time.start)/a.book.time.dt)+1;
  const extra=samples*list.reduce((v,r)=>v+r.spec.targets.length,0);
  const work=3*(a.work+extra);
  const affordable=Math.floor(BOUNDS.studyWork/work);
  if(!affordable)fail("Reduce the horizon or the size of this assembly to test one combination on both grids.");
  const count=Math.min(q.limit,affordable,Number(total-first));
  const next=first+BigInt(count);
  const quote={total:String(total),start:q.start,tested:count,work:count*work,
    complete:first===0n&&next===total,next:next<total?String(next):null,
    capped:affordable<q.limit&&next<total,
    instances:list.length,definitions:new Set(list.map(r=>r.definition)).size,
    readings:list.reduce((sum,r)=>sum+r.spec.signals.length,0),
    cost:list.reduce((sum,r)=>sum+r.spec.signals.reduce((v,s)=>v+s.cost,0),0)};
  return {request:q,list,readings,quote,first,work};
}
type Prepared=ReturnType<typeof plan>;

function trial(a:Assembly,p:Prepared,linear:bigint):Row{
  const cases=digits(linear,p.list),id=String(linear);
  try{
    const {system,settings}=install(a,p.list,cases);
    if(system.work*3>p.work)fail("Installed work exceeds the quoted bound.");
    const u=evaluate(system,settings),v=evaluate(system,settings,true);
    const normal=summarize(u),fine=summarize(v);
    const data:[number,number][]=p.readings.map((measurement)=>{
      const {index:j,path}=measurement;
      if(u.readings[j]?.variable!==path||v.readings[j]?.variable!==path)fail("The installed measurements changed order.");
      measurement.unit=u.readings[j].unit;
      return [u.readings[j].value,v.readings[j].value];
    });
    const status=!normal.pass||!fine.pass?"miss":normal.tests&&fine.tests?"pass":"unchecked";
    const checks=normal.tests+fine.tests;
    const flags=(t:Check)=>t.misses+t.negative+t.capacity+t.warnings;
    const failures=(t:Result)=>t.readings.filter(m=>m.pass===false);
    const readings=[...failures(u),...failures(v)];
    const localFailures=p.list.map(s=>readings.filter(m=>within(m.scope,s.path)).length);
    const misses=flags(normal)+flags(fine);
    const otherFailures=misses-readings.filter(m=>p.list.some(s=>within(m.scope,s.path))).length;
    const issue=normal.issue??fine.issue;
    return {id,cases,status,normal,fine,definitions:system.book.definitions.length,
      data,checks,misses,localFailures,otherFailures,...(issue?{issue}:{})};
  }catch(e){
    return {id,cases,status:"invalid",data:[],checks:0,misses:0,localFailures:[],otherFailures:0,
      issue:(e instanceof Error?e.message:"This combination could not be tested.").slice(0,220)};
  }
}

// Interval-box overlap is local to an observation. An operator may
// withhold a decision for a particular observation instead of forcing
// one all-or-nothing answer over a connected overlap chain.
function overlap(a:Row,b:Row,list:Installation[]){
  return list.every(({spec:m},i)=>m.signals.every(({index:k,tolerance:d})=>{
    const u=m.cases[a.cases[i]].values[k],v=m.cases[b.cases[i]].values[k];
    return u+d>=v-d&&u-d<=v+d;
  }));
}
function classify(rows:Row[],p:Prepared):Decision[]{
  const bad=rows.filter(r=>r.status!=="pass");
  const all=rows.map((r):Decision=>{
    const conflicts=bad.filter(s=>r.id!==s.id&&overlap(r,s,p.list)).map(s=>s.id);
    const confidence=r.status!=="pass"?"blocked":!p.quote.complete?"partial":conflicts.length?"conditional":"clear";
    return {...r,confidence,conflicts};
  });
  const clear=all.filter(r=>r.confidence==="clear");
  for(const r of all){
    if(r.confidence==="clear"||!clear.length)continue;
    const distance=(candidate:Row)=>r.cases.reduce((d,k,i)=>d+Number(k!==candidate.cases[i]),0);
    let choice=clear[0];
    for(const candidate of clear.slice(1))if(distance(candidate)<distance(choice))choice=candidate;
    r.alternative=choice.id;
  }
  return all;
}

export function compute(a:Assembly,input:unknown,progress?:(done:number,total:number)=>void){
  const p=plan(a,input);
  const {list,readings,quote}=p;
  const rows=classify(Array.from({length:quote.tested},(_,j)=>{
    const row=trial(a,p,p.first+BigInt(j));
    progress?.(j+1,quote.tested);
    return row;
  }),p);
  const count=(s:Status)=>rows.filter(r=>r.status===s).length;
  const clear=rows.filter(r=>r.confidence==="clear").length;
  const conditional=rows.filter(r=>r.confidence==="conditional").length;
  const summary={...quote,pass:count("pass"),miss:count("miss"),invalid:count("invalid"),unchecked:count("unchecked"),clear,conditional};
  return {request:p.request,list,readings,summary,rows};
}
export type Study=ReturnType<typeof compute>;

export function channels(s:Study){
  return s.list.flatMap((device,i)=>device.spec.signals.map(signal=>({
    ...signal,i,path:join(device.path,device.spec.basis[signal.index].path),
    unit:device.spec.basis[signal.index].unit
  })));
}

/** Only observations inside tested boxes can support a decision. The
 * original controls stay fixed. All calls are local simulations. */
export function match(s:Study,observed:Record<string,number>){
  const inputs=channels(s);
  if(Object.keys(observed).length!==inputs.length||inputs.some(v=>!Object.hasOwn(observed,v.path)||!Number.isFinite(observed[v.path])))
    fail("Enter exactly the declared readings as finite numbers.");
  const rows=s.rows.filter(row=>inputs.every(({i,path,index,tolerance})=>{
    const u=s.list[i].spec.cases[row.cases[i]].values[index],x=observed[path];
    return x>=u-tolerance&&x<=u+tolerance;
  }));
  const failures=rows.filter(r=>r.status!=="pass").map(r=>r.id);
  const status=!s.summary.complete?"partial":!rows.length?"outside":failures.length?"hold":"matched";
  const layout=(row:Row)=>row.cases.map((n,i)=>s.list[i].spec.cases[n].rank);
  if(status==="matched"&&new Set(rows.map(row=>layout(row).join(","))).size!==1)
    fail("Matches disagree on the selected layouts.");
  return {status,possible:rows.map(r=>r.id),failures,layouts:status==="matched"?layout(rows[0]):null};
}

export function sample(s:Study,row:Row){
  return Object.fromEntries(channels(s).map(v=>[v.path,s.list[v.i].spec.cases[row.cases[v.i]].values[v.index]]));
}

export function readings(s:Study,row:Row){
  return s.readings.flatMap((v,j)=>{
    const pair=row.data[j];
    if(!pair)return [];
    const pass=(x:number)=>(v.min===undefined||x>=v.min)&&(v.max===undefined||x<=v.max);
    const tested=v.min!==undefined||v.max!==undefined;
    return [{...v,normal:pair[0],fine:pair[1],pass:tested?pair.every(pass):null}];
  });
}
