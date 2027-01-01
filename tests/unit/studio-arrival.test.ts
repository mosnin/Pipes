// @vitest-environment node
import { expect,it } from "vitest";
import { extrema } from "@/components/studio/arrival/lines";
import { assemble } from "@/domain/studio/assemble";
import { evaluate } from "@/domain/studio/evaluate";
import { shiftTransfer,transferClock,transferPlan } from "@/domain/studio/examples/shift-transfer";
import { checkTransition } from "@/domain/studio/transitions/agent";
import { design,packet,solve } from "@/domain/studio/transitions/run";
import { verify,analyze,type Evidence } from "@/domain/studio/arrival/game";
import { history,prepareClock,program,quick } from "@/domain/studio/arrival/clock";
import { evidence,replay,study } from "@/domain/studio/arrival/simulation";
import { advise } from "@/domain/studio/arrival/advice";

const source=shiftTransfer(),a=assemble(source),d=design(a,transferPlan),r=solve(a,d);
const clock=(patch:object={})=>prepareClock(a,r,{...transferClock,...patch});
const s=clock(),table=study(a,s);
const uncertain={dispatch:[[0,0],[3,6]],duration:{"east.moved":[1,3],"west.moved":[1,2]}};

it("retains excursions in time order on narrow plots and keeps the last reading",()=>{
  expect(extrema([])).toEqual([]);
  expect(extrema([2])).toEqual([0]);
  expect(extrema([0,-2,3,-5,-5,2,8,-8,2,2],2)).toEqual([0,2,3,6,7,9]);
  expect(()=>extrema([2],0)).toThrow();
  for(const count of [319,320,321,540,541,12001,400000]){
    const values=Array<number>(count).fill(1);
    values[Math.floor(count/2)]=-3;values[Math.floor(count/2)+1]=7;
    const points=extrema(values,320);
    expect(points.length).toBeLessThanOrEqual(642);
    expect(points).toEqual([...new Set(points)].sort((a,b)=>a-b));
    expect(points).toContain(0);
    expect(points).toContain(count-1);
    expect(points.map(i=>values[i]).filter(v=>v!==1)).toEqual([-3,7]);
  }
});

it("keeps a single store over two shifts and distinguishes a trajectory from a fresh start",()=>{
  expect(r.schedule).toMatchObject({status:"optimal",best:2,guarantee:4});
  expect(r.facts.map(v=>v.kind)).toEqual(Array(4).fill("measured"));
  const late=replay(a,s,0,2);
  expect(late.cell).toMatchObject({state:"fail",reason:"criteria",value:-4,coarse:-4,end:64,drift:0});
  expect(late.trace?.final?.filter((_,i)=>i%2===0)).toEqual([40,44,48,52,52,52,56,60,64]);
  expect(late.timeline).toMatchObject({start:[0,4],arrive:[3,5]});
  expect(table.counts).toEqual({passes:3,unresolved:0,runs:18});
  for(let p=0;p<3;p++)for(let w=0;w<3;w++){
    const cell=replay(a,s,p,w).cell;
    expect(cell.end).toBe(56+4*(w-p));
    expect(cell.endCoarse).toBe(cell.end);
    expect(cell.state==="pass").toBe(p===w);
  }
});
it("requires observations but no foreknowledge of future completion times",()=>{
  const {fixed,responsive,hindsight}=table.games;
  expect(fixed).toMatchObject({state:"fail",counter:[1,0,0]});
  expect(responsive).toMatchObject({state:"pass",plans:[0,1,2],finish:7,score:4});
  expect(hindsight.plans).toEqual(responsive.plans);
  expect(()=>verify(s.shape,table.rows,"fixed","plans",responsive.plans!)).toThrow("later observation");
  const wide=clock(uncertain),future=study(a,wide);
  expect(future.games).toMatchObject({fixed:{state:"fail"},responsive:{state:"fail"},hindsight:{state:"pass"}});
  expect(()=>verify(wide.shape,future.rows,"responsive","plans",future.games.hindsight.plans!)).toThrow(/future/);
  expect(verify(wide.shape,future.rows,"responsive","counter",future.games.responsive.counter!)).toBe(true);
});
it("tightens the completion deadline and distinguishes missing reviews from measured failures",()=>{
  const tight=study(a,clock({deadline:6}));
  expect(tight.games.hindsight).toMatchObject({state:"fail",counter:[2,2,2]});
  expect(tight.rows.filter(t=>t.reason==="deadline")).toHaveLength(3);
  const rest=study(a,clock({review:2,dispatch:[[0,0],[2,3]]}));
  expect(rest.rows.filter(t=>t.reason==="review")).toHaveLength(5);
  const flex=study(a,clock({handoff:undefined}));
  expect(flex.games.fixed).toMatchObject({state:"pass",finish:6,plans:[1,1,1],score:0});
  expect(flex.counts).toMatchObject({passes:8});
});
it("counts attempts at both resolutions, excludes clock conflicts and holds model failures",()=>{
  const failed=study(a,{...s,changes:s.changes.map(c=>({...c,path:"missing"}))});
  expect(failed.counts).toEqual({unresolved:9,runs:9,passes:0});
  expect(failed.games.responsive.state).toBe("open");
  const partial=study(a,clock(uncertain));
  expect(partial.counts).toEqual({unresolved:0,runs:38,passes:6});
  expect(replay(a,s,0,1).runs).toBe(2);
});
it("selects by the common deadline before optimizing the worst result",()=>{
  const shape={starts:[1,2],times:[2,1]};
  const rows:Evidence[]=[1,3,2,4].map((finish,i)=>({state:"pass",finish,score:[1,8,7,9][i]}));
  expect(analyze(shape,rows,"minimum").responsive).toMatchObject({finish:3,score:7,plans:[1,0]});
  expect(analyze(shape,rows,"maximum").responsive).toMatchObject({finish:3,score:8});
  rows[1].state="open";
  expect(analyze(shape,rows,"minimum").responsive).toMatchObject({finish:4,possible:3});
  rows[3].state="fail";
  expect(analyze(shape,rows,"minimum").responsive).toMatchObject({state:"open",possible:3});
  expect(()=>verify(shape,rows,"responsive","counter",[0])).toThrow(/omits/);
});
it("merges simultaneous completions at exactly the source tick and holds values on half ticks",()=>{
  const other=solve(a,design(a,{...transferPlan,rule:{bound:0,agents:2}}));
  const fresh=quick(a,other),q=prepareClock(a,other,fresh);
  expect(fresh.dispatch).toEqual([[0,0]]);
  const events=program(q,history(q,0,0));
  expect(events).toEqual([{tick:1,values:{"east.moved":1,"west.moved":1}}]);
  const values=evaluate(a,{},true,false,undefined,undefined,events).run.series["east.moved"];
  expect(Array.from(values).slice(0,5)).toEqual([0,0,1,1,1]);
  expect(()=>evaluate(a,{},false,false,undefined,undefined,events.concat(events))).toThrow("Merge");
  expect(()=>evaluate(a,{},false,false,undefined,undefined,[...events,{...events[0],tick:2}])).toThrow("just one");
  expect(()=>evaluate(a,{},false,false,undefined,undefined,[{tick:1,values:{bad:1}}])).toThrow();
});
it("checks clocks, bounded products, installed names, measurement ranges and receipt indices",()=>{
  for(const patch of [{dispatch:[[0,0]]},{duration:{bad:[1,1]}},{duration:{"east.moved":[0,2]}},
    {duration:{"east.moved":[1,1.5]}},{review:-1},{dispatch:[[0,0],[1,8]]},{deadline:9},
    {handoff:{target:"grid",min:0}},{handoff:{target:"store",min:2,max:1}},{extra:true}]){
    expect(()=>clock(patch)).toThrow();
  }
  expect(()=>history(s,3,0)).toThrow();
  expect(()=>history(s,0,-1)).toThrow();
  const b=assemble({...source,time:{...source.time,dt:.5}});
  expect(()=>prepareClock(b,r,{dispatch:[[0,15],[0,15]],duration:{"east.moved":[1,8],"west.moved":[1,8]},deadline:16})).toThrow("4,096");
});

function record(east:number){
  return {issued:0,arrived:{"east.moved":east},checked:east+1,receipts:[
    {kind:"setting",round:1,receipt:"first",job:0,outcome:"confirmed",crew:["east"],value:1},
    {kind:"review",round:1,receipt:"measure",reviewer:"lead",reading:4,accepted:true}
  ]};
}

it("conditions the next dispatch only on a reviewed history, stopping if the tick is missed",async()=>{
  const parent=await packet(a,d,r),proof=await evidence(parent,table);
  const next=(x:object)=>advise(parent,s,proof,{digest:proof.digest,now:0,completed:[],...x});
  expect(next({})).toMatchObject({status:"due",tick:0,paths:["east.moved"],remaining:3,external_action_authorized:false});
  for(let first=1;first<=3;first++){
    const entry=record(first);
    expect(next({now:first+1,completed:[entry]})).toMatchObject({status:"wait",tick:first+3,paths:["west.moved"],remaining:1});
    expect(next({now:first+3,completed:[entry]}).status).toBe("due");
    expect(next({now:first+4,completed:[entry]})).toMatchObject({status:"held",paths:[]});
    const west={issued:first+3,arrived:{"west.moved":first+4},checked:first+4,receipts:[
      {kind:"setting",round:2,receipt:"second",job:1,outcome:"confirmed",crew:["west"],value:1},
      {kind:"review",round:2,receipt:"other",reviewer:"lead",reading:4,accepted:true}
    ]};
    expect(next({now:first+4,completed:[entry,west]})).toMatchObject({status:"complete",reviewed:2,paths:[]});
  }
  expect(next({policy:"fixed"}).status).toBe("held");
  expect(()=>next({policy:"hindsight"})).toThrow();
  expect(()=>next({digest:"fag_"+"0".repeat(64)})).toThrow();
  const east=record(1),[job,check]=east.receipts;
  for(const bad of [{...east,issued:1},record(4),{...east,arrived:{}},{...east,checked:1},
    {...east,receipts:[job]},{...east,receipts:[job,{...check,reviewer:"east"}]},
    {...east,receipts:[job,{...check,accepted:false}]},{...east,receipts:[{...job,outcome:"uncertain"},check]}]){
    expect(next({now:5,completed:[bad]})).toMatchObject({status:"held",reviewed:0,paths:[]});
  }
});

it("pins both clocks and the exact plan on a compact read request",async()=>{
  const base={show:"timed",preset:"transfer"};
  const call=(timing:object,offset=0,limit=4)=>checkTransition(a,{...base,timing},offset,limit);
  const q=await call({show:"quote"});
  expect(q).toMatchObject({runnable:true,cells:9,calls:18,setup:8});
  if(!("request" in q))throw Error("Missing timing reference");
  const v=await call({expected:q.request});
  if(!("digest" in v))throw Error("Missing result reference");
  const expected=v.digest;
  expect(v).toMatchObject({passes:3,external_action_authorized:false});
  expect(await call({show:"certificate",expected,game:"responsive"},1,1)).toMatchObject({items:[{world:1,choose:1}],next:2});
  expect(await call({show:"cells",expected},2,1)).toMatchObject({items:[{world:2,plan:0,reason:"criteria",end:64}]});
  expect(await call({show:"world",expected,world:2},0,1)).toMatchObject({next:1,items:[{path:"east.moved",ticks:3}]});
  expect(await call({show:"calendar",expected,plan:2})).toMatchObject({starts:[0,6]});
  expect(await call({show:"trace",expected,plan:0,world:2},16,1)).toMatchObject({items:[{time:8,value:-4,handoff:64}],total:17});
  expect(await call({show:"follow",expected,history:{digest:expected,now:2,completed:[record(1)]}})).toMatchObject({tick:4,items:["west.moved"]});
  await expect(call({clock:{...transferClock,deadline:6},expected})).rejects.toThrow("changed");
  await expect(call({clock:{...transferClock,review:2},expected:q.request})).rejects.toThrow("changed");
  await expect(call({show:"world",world:99})).rejects.toThrow();
  await expect(call({show:"certificate"})).rejects.toThrow();
  await expect(call({show:"quote",expected})).rejects.toThrow();
  await expect(call({show:"trace",world:0})).rejects.toThrow();
  await expect(checkTransition(a,{show:"summary",preset:"transfer",timing:{}})).rejects.toThrow();
});
