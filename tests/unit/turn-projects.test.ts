// @vitest-environment node
import {describe,expect,it} from "vitest";
import {turnPlan} from "@/domain/cloud/turn-plan";
import {turnAt,turnSequence,type TurnTable} from "@/domain/cloud/turns";
import {turnLog} from "@/domain/cloud/turn-log";
import {planOf,type Plan} from "@/domain/cloud/plan";
import {advanceClock,commandSchema,finalize,startProject,transition,type Identity} from "@/domain/cloud/runtime";
import {composeSystems,instanceOf,ports} from "@/domain/cloud/hierarchy";
import {packet,type Version} from "@/domain/cloud/records";

const job="prj_"+"a".repeat(32);
const table:TurnTable={lanes:[{source:"a",batch:2},{source:"b",batch:3}],
  slots:3,fixed:[1],control:[3],outcomes:["unknown","pass","pass","fail"],start:5,unit:"min",cadence:2};
const key=(n:number)=>"bp_"+n.toString(16).padStart(32,"0");
const make=(plan:Plan,n=1):Version=>({state:"published",id:key(n),plan,createdBy:"person",createdAt:0,rev:1,pins:{}});
const owner:Identity={type:"user",id:"reviewer"},worker=(id:string):Identity=>({id,type:"agent"});
function create(plan:Plan){
  const p=startProject({id:job,input:"Future requests",version:key(8)},{at:0,plan,actor:owner});
  function run(actor:Identity,action:object,at=0){
    const r=transition(p,commandSchema.parse(action),{at,plan,actor});
    finalize(p,plan,[],at);
    return r;
  }
  const claim=(actor:Identity,taskId:string,at=0)=>run(actor,{op:"claim",taskId,turn:true,leaseSeconds:15},at);
  const send=(actor:Identity,id:string,lane:number,evidence:string,at=0,ticket?:string)=>{
    const work=packet(p,plan,id);
    const result=JSON.stringify({ticket:ticket??work.turn!.ticket,lane,evidence});
    return run(actor,{op:"report",taskId:id,success:true,costMicros:1,attempt:work.attempt,result},at);
  };
  const approve=(actor=owner,taskId="review",ok=true,at=0)=>run(actor,{op:"decide",taskId,approve:ok,result:"Reviewed"},at);
  return {p,run,claim,send,approve};
}

describe("turn projects",()=>{
  it("counts batches per stream and omits fixed turns from the order number",()=>{
    expect(turnAt(table,[])).toMatchObject({turn:1,owner:"fixed",at:5,kept:2,
      choices:[{lane:1,batch:1,commands:3,kept:2}]});
    expect(turnAt(table,[1])).toMatchObject({turn:2,owner:"outside",at:7,prefix:"B",choices:[
      {lane:0,batch:1,commands:2,kept:1},{lane:1,batch:2,commands:3,kept:1}]});
    expect(turnAt(table,[1,0])).toMatchObject({turn:3,at:9,owner:"dispatcher",prefix:"BA",choices:[{lane:1,batch:2}]});
    expect(()=>turnAt(table,[0])).toThrow();
    expect(()=>turnAt(table,[1,1,0])).toThrow();
    const all=turnPlan({...table,fixed:[0,1,0],outcomes:["pass"],control:[]});
    const {p,claim,send,approve}=create(all);
    for(const [i,lane] of [0,1,0].entries()){
      const id="turn_"+(i+1);
      claim(worker("intake"),id);
      send(worker("intake"),id,lane,"e"+i);
    }
    approve();
    expect(JSON.parse(p.work.transcript.result!)).toMatchObject({order:0,sequence:"ABA"});
  });

  it("keeps former claimants out of the opposing role and review even after timeout",()=>{
    const plan=turnPlan(table),{p,claim,send,approve}=create(plan);
    const human:Identity={type:"user",id:"former"};
    claim(human,"turn_1");
    const ticket=packet(p,plan,"turn_1").turn!.ticket;
    expect(advanceClock(p,{actor:owner,plan,at:15001})).toMatchObject([{type:"expired",attempt:1}]);
    const a=worker("intake"),b=worker("control");
    claim(a,"turn_1",15002);
    expect(()=>send(a,"turn_1",1,"ticket",15003,ticket)).toThrow(/another claim/);
    expect(()=>send(a,"turn_1",0,"bad",15003)).toThrow(/streams/);
    expect(p.work.turn_1).toMatchObject({phase:"leased",attempt:2,charged:10000});
    send(a,"turn_1",1,"ref1",15004);
    claim(a,"turn_2",15005);
    send(a,"turn_2",0,"ref2",15006);
    for(const id of [a,human])expect(claim(id,"turn_3",15007)).toMatchObject({type:"idle"});
    claim(b,"turn_3",15008);
    expect(()=>send(b,"turn_3",1,"ref1",15009)).toThrow(/already/);
    send(b,"turn_3",1,"ref3",15010);
    expect(p.work.transcript).not.toHaveProperty("result");
    expect(()=>approve(human,"review",true,15011)).toThrow(/did not claim/);
    expect(()=>approve(b,"review",true,15011)).toThrow();
    approve(owner,"review",false,15012);
    expect(p.state).toBe("failed");
    expect(turnLog(plan,plan.tasks.at(-1)!,p)).toMatchObject({sequence:"BAB",order:2,reviewState:"rejected",released:false});
    expect(p.work.transcript).not.toHaveProperty("result");
  });

  it("isolates repeated mounts with independent clocks, duties and reviews",()=>{
    const cell=make(turnPlan(table));
    const wrap=(v:Version,id:number,name:string):Version=>({...make(v.plan,id),...composeSystems({name,goal:"Check separate cells",
      wiring:{parts:[{id:"east",version:v.id},{id:"west",version:v.id}],links:[]}},[v])});
    const factory=wrap(cell,2,"Plant"),{plan,hierarchy}=wrap(factory,3,"Group");
    const {inputs,outputs}=ports(plan);
    expect(inputs).toHaveLength(4);
    expect(outputs).toHaveLength(4);
    const {p,claim,send,approve}=create(plan);
    const groups=inputs.map(k=>turnSequence(plan,plan.tasks.find(t=>t.id===k)!)!);
    expect(inputs.map(id=>instanceOf(hierarchy,id)?.path)).toEqual(["east.east","east.west","west.east","west.west"]);
    const crews=[worker("north"),worker("south")];
    for(let turn=0;turn<3;turn++){
      const order=turn===1?[3,0,1,2]:[2,1,0,3];
      for(const i of order){
        const {tasks,output}=groups[i],id=tasks[turn].id,actor=crews[(i+Number(turn===2))%2];
        expect(tasks[turn].duties?.[0].group).toBe(output.id);
        expect(claim(actor,id).type).toBe("claimed");
        const work=packet(p,plan,id,hierarchy);
        expect(work.instance?.task).toBe("turn_"+(turn+1));
        expect(work.turn?.turn).toBe(turn+1);
        expect(work.inputs).toEqual([]);
        if(turn===2)expect(work.input).toBe("");
        send(actor,id,turn===0?1:turn===1?i%2:1-i%2,"E"+turn);
      }
    }
    for(const id of outputs)expect(p.work[id].phase).toBe("pending");
    for(const [i,group] of groups.entries()){
      approve(owner,group.review.id);
      const recorded=turnLog(plan,group.review,p)!;
      expect(recorded).toMatchObject({released:true,entry:inputs[i],sequence:i%2?"BBA":"BAB",order:i%2?1:2});
      expect(JSON.parse(p.work[group.output.id].result!)).toMatchObject({order:recorded.order,evidence:["E0","E1","E2"]});
      expect(outputs.filter(id=>p.work[id].result)).toHaveLength(i+1);
    }
    expect(p.state).toBe("completed");
  });

  it("releases only the approved output at a results link and strips project text from a starting dispatcher",()=>{
    const first=make(turnPlan(table));
    const second=make(turnPlan({...table,slots:1,fixed:[],control:[1],outcomes:["fail","pass"]}),2);
    const {plan}=composeSystems({name:"Line",goal:"Two records",wiring:{
      parts:[{id:"a",version:first.id},{id:"b",version:second.id}],
      links:[{from:"a",to:"b",mode:"results"}]}},[first,second]);
    const {p,claim,send,approve}=create(plan);
    const [a,b]=plan.tasks.filter(t=>t.turn?.table);
    const seq=turnSequence(plan,a)!;
    expect(b.needs).toEqual([seq.output.id]);
    for(const [i,t] of seq.tasks.entries()){
      const actor=worker(t.role);
      claim(actor,t.id);
      send(actor,t.id,[1,1,0][i],"source"+i);
    }
    const c=worker("downstream");
    expect(claim(c,b.id).type).toBe("idle");
    approve(owner,seq.review.id);
    expect(claim(c,b.id).type).toBe("claimed");
    expect(packet(p,plan,b.id)).toMatchObject({turn:{owner:"dispatcher",prefix:""},input:"",inputs:[]});
  });

  it("rejects broken imports, permission changes and bypasses of the final review",()=>{
    const edits:((p:Plan)=>void)[]=[
      p=>{delete p.tasks[0].turn!.table;},p=>{delete p.tasks[0].duties;},p=>{p.tasks[1].turn!.step=1;},
      p=>{p.tasks[0].turn!.table!.control=[1];},p=>{p.tasks[0].turn!.table!.outcomes[2]="unknown";},
      p=>{delete p.tasks[1].waitOnly;},p=>{p.tasks[1].duties![0].side="build";},
      p=>{p.tasks[3].kind="agent";},p=>{p.tasks[3].waitOnly=["turn_3"];},
      p=>{p.tasks[4].needs=["turn_3"];delete p.tasks[4].waitOnly;},
      p=>{p.tasks.push({...p.tasks[3],id:"leak",needs:["turn_1"]});},
      p=>{p.tasks.push({...p.tasks[3],id:"leak",needs:["review"]});},
      p=>{p.tasks[0].turn!.table!.lanes[1].source="a";}
    ];
    for(const change of edits){
      const copy=turnPlan(structuredClone(table));
      change(copy);
      expect(()=>planOf(copy),String(change)).toThrow();
    }
  });

  it("keeps the longest fixed chain and 96-character references within one result",()=>{
    const plan=turnPlan({...table,slots:12,fixed:Array(12).fill(1),control:[],outcomes:["pass"]});
    const {p,claim,send,approve}=create(plan);
    for(let k=1;k<=12;k++){
      const actor=worker("a"),id="turn_"+k;
      claim(actor,id);
      send(actor,id,1,("ref"+k).padEnd(96,"a"));
    }
    approve();
    expect(p.work.transcript.result?.length).toBeLessThan(2048);
    expect(JSON.parse(p.work.transcript.result!)).toMatchObject({sequence:"BBBBBBBBBBBB",order:0});
  });
});
