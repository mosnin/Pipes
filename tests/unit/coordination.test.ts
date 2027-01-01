// @vitest-environment node
import {expect,it} from "vitest";
import {turnPlan} from "@/domain/cloud/turn-plan";
import {turnSequence,type TurnTable} from "@/domain/cloud/turns";
import {turnLog} from "@/domain/cloud/turn-log";
import {planOf,type Plan} from "@/domain/cloud/plan";
import {composeSystems} from "@/domain/cloud/hierarchy";
import {commandSchema,finalize,startProject,transition,type Identity} from "@/domain/cloud/runtime";
import {packet,type Version} from "@/domain/cloud/records";
import {blankPool,poolCells} from "@/domain/cloud/reservations/solve";
import {compare,groupsOf} from "@/domain/cloud/coordinated/blocks";
import {coordinate,coordinateVersion} from "@/domain/cloud/coordinated/draft";
import {measure,trace,obstruction} from "@/domain/cloud/coordinated/play";
import {synthesize} from "@/domain/cloud/coordinated/game";

const id=(n:number)=>"bp_"+String(n).padStart(32,"0");
const version=(n:number,plan:Plan):Version=>({id:id(n),plan,state:"published",rev:1,pins:{},createdAt:1,createdBy:"operator"});
const t:TurnTable={start:0,slots:4,control:[2,3],unit:"s",cadence:2,fixed:[],
  outcomes:Array.from({length:16},(_,i)=>i.toString(2).padStart(4,"0").includes("00")?"fail":"pass"),
  lanes:[{source:"one",batch:1},{source:"two",batch:1}]};
function mount(v:Version) {
  return composeSystems({name:"Pair",goal:"Obtain two records.",wiring:{parts:[
    {id:"one",version:v.id},{id:"two",version:v.id}
  ]}},[v]);
}
function setup(){
  const site=mount(version(1,turnPlan(t)));
  const both=mount({...version(2,site.plan),...site});
  const v={...version(3,both.plan),...both};
  const input=blankPool(poolCells(both.plan));
  input.capacity=14;
  for(const [i,c] of input.cells.entries()){c.amounts=[4,2];c.first=c.last=i<2?1:2;}
  return {v,input};
}

function create(plan:Plan){
  const user:Identity={id:"observer",type:"user"};
  const intake:Identity={id:"reader",type:"user"};
  const dispatch:Identity={id:"dispatch",type:"agent"};
  const p=startProject({id:"prj_"+"7".repeat(32),version:id(4),input:"restricted goal"},{actor:user,plan,at:0});
  function run(actor:Identity,cmd:object){
    const r=transition(p,commandSchema.parse(cmd),{at:0,actor,plan});
    finalize(p,plan,[],0);
    return r;
  }
  const claim=(actor:Identity,taskId:string)=>run(actor,{op:"claim",taskId,turn:true,leaseSeconds:15});
  const report=(actor:Identity,taskId:string,lane:number)=>{
    const {attempt,turn}=packet(p,plan,taskId);
    const result=JSON.stringify({ticket:turn!.ticket,lane,evidence:"private_"+taskId});
    return run(actor,{op:"report",taskId,attempt,success:true,costMicros:1,result});
  };
  const record=(actor:Identity,taskId:string,lane:number)=>{claim(actor,taskId);report(actor,taskId,lane);};
  const approve=(actor:Identity,taskId:string)=>run(actor,{op:"decide",taskId,approve:true,result:"Reviewed"});
  return {p,user,intake,dispatch,report,claim,record,approve};
}

it("distinguishes static screening and all causal outside obligations, including at a short limit",()=>{
  const {v,input}=setup();
  const r=compare(v.plan,input);
  expect(r).toMatchObject({total:"1296",external:"256"});
  expect(r.prior).toMatchObject({root:{kept:BigInt(1152),screened:BigInt(1280)}});
  expect(r.current).toMatchObject({root:{kept:BigInt(1280),screened:BigInt(1280)}});
  if(r.prior.status!=="fits")throw Error("Expected a policy");
  expect(obstruction(r.prior,[1,1,0,0])).toMatchObject({complete:true,rows:[
    {move:4,lane:0,load:12,over:0},{move:5,lane:0,load:16,over:2}]});
  const lose=compare(v.plan,{...input,capacity:10}).current;
  if(lose.status!=="short")throw Error("Expected no policy");
  expect(lose.root.screened).toBe(BigInt(480));
  const proof=obstruction(lose,[],1000);
  expect(proof.complete).toBe(true);
  expect(proof.rows.some(r=>r.over>0)).toBe(true);
  expect(obstruction(lose,[],1).complete).toBe(false);
  expect(synthesize(lose.tracks,14,"current",1)).toMatchObject({status:"incomplete",states:1});
});

it("uses only earlier local observations and admitted lanes when deciding, reporting and replaying",async()=>{
  const {v,input}=setup();
  const {plan}=await coordinate(v.id,v.plan,input,"current");
  const {p,dispatch,intake,user,report,claim,record,approve}=create(plan);
  const {g}=groupsOf(plan).groups[0];
  const a=g.tracks.map(c=>c.tasks);
  expect(g.moves.slice(0,6).map(m=>m.id)).toEqual([a[0][0],a[1][0],a[2][0],a[3][0],a[0][1],a[1][1]]);
  const history=()=>new Map(g.moves.flatMap(m=>p.work[m.id].turn?[[m.id,p.work[m.id].turn!.lane] as const]:[]));
  record(intake,a[1][0],1);
  expect(measure(g,history())).toMatchObject({reported:1,remaining:"848"});
  record(intake,a[0][0],1);
  record(intake,a[2][0],0);
  expect(claim(dispatch,a[0][1])).toEqual({type:"idle"});
  expect(p.work[a[0][1]]).toMatchObject({attempt:0,phase:"pending"});
  record(intake,a[3][0],0);
  expect(claim(intake,a[0][1])).toEqual({type:"idle"});
  record(dispatch,a[0][1],0);
  expect(claim(intake,a[1][1])).toEqual({type:"idle"});
  claim(dispatch,a[1][1]);
  const info=packet(p,plan,a[1][1]);
  expect(info).toMatchObject({inputs:[],input:"",turn:{prefix:"B",choices:[{lane:1}]}});
  expect(JSON.stringify(info)).not.toContain("private_");
  expect(()=>report(dispatch,a[1][1],0)).toThrow(/available/);
  expect(p.work[a[1][1]].phase).toBe("leased");
  report(dispatch,a[1][1],1);
  const path=trace(g,[1,1,0,0,0,1]);
  for(const m of path.slice(6)){
    if(m.index===14){
      const early=turnSequence(plan,plan.tasks.find(t=>t.id===a[0][0])!)!;
      expect(turnLog(plan,early.review,p)?.waitingFor).toBe(2);
      expect(()=>approve(user,early.review.id)).toThrow(/pending/);
    }
    record(m.owner==="dispatcher"?dispatch:intake,m.id,m.lane);
  }
  expect(measure(g,history())).toMatchObject({remaining:"1",reported:16});
  const sequence=turnSequence(plan,plan.tasks.find(t=>t.id===a[1][0])!)!;
  expect(turnLog(plan,sequence.review,p)?.rows[1].choices?.map(x=>x[0])).toEqual([1]);
  expect(()=>approve(intake,sequence.review.id)).toThrow();
  approve(user,sequence.review.id);
  expect(p.work[sequence.output.id].phase).toBe("done");
});

it("recomputes the plan, refuses edits to the barriers and preserves the group on every remount",async()=>{
  const {v,input}=setup();
  const {plan,request}=await coordinate(v.id,v.plan,input,"prior");
  expect((await coordinateVersion(v,request)).plan).toEqual(plan);
  await expect(coordinateVersion(v,{...request,timing:"current"})).rejects.toThrow(/changed/);
  const child=version(4,plan);
  const {plan:parent}=mount(child);
  const groups=groupsOf(parent).groups;
  expect(groups).toHaveLength(2);
  expect(new Set(groups.flatMap(group=>group.g.moves.map(m=>m.id))).size).toBe(32);
  expect(groups.every(q=>q.g.root.kept===BigInt(1152))).toBe(true);
  expect(()=>poolCells(plan)).toThrow(/coordinated/);
  const a=structuredClone(plan);
  const [k,ids]=[...groupsOf(a).wait].find(([,x])=>x.length)!;
  const task=a.tasks.find(t=>t.id===k)!;
  task.waitOnly=task.waitOnly!.filter(id=>id!==ids[0]);
  expect(()=>planOf(a)).toThrow(/barrier/);
  expect(()=>groupsOf(a)).toThrow(/barrier/);
  const b=structuredClone(plan);
  const leader=b.tasks.find(t=>t.turn?.agreement)!;
  leader.turn!.agreement!.input.capacity=10;
  expect(()=>planOf(b)).toThrow(/covers/);
  await expect(coordinate(v.id,v.plan,{...input,capacity:10},"current")).rejects.toThrow(/covers/);
  for(const patch of [{last:3},{keep:2},{id:"missing"}]){
    const broken={...input,cells:[{...input.cells[0],...patch},...input.cells.slice(1)]};
    expect(()=>compare(v.plan,broken)).toThrow();
  }
});
