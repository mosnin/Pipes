// @vitest-environment node
import {describe,expect,it} from "vitest";
import {turnPlan} from "@/domain/cloud/turn-plan";
import {type TurnTable} from "@/domain/cloud/turns";
import {retainedPool,type Version} from "@/domain/cloud/records";
import {startProject} from "@/domain/cloud/runtime";
import {type Cell} from "@/domain/cloud/reservations/local";
import {frontier,SEARCH_LIMITS} from "@/domain/cloud/reservations/frontier";
import {blankPool,checkCalendar,materialize,poolCells,score,solvePool,witness} from "@/domain/cloud/reservations/solve";
import {reservation,requestFor,reserveVersion} from "@/domain/cloud/reservations/draft";
import {readPool} from "@/domain/cloud/reservations/measure";
import {inspectPool} from "@/domain/cloud/reservations/agent";
import {poolObligations} from "@/domain/cloud/reservations/systems-pro";

const table:TurnTable={lanes:[{source:"a",batch:1},{source:"b",batch:1}],slots:4,fixed:[],control:[2,3],
  outcomes:Array.from({length:16},(_,i)=>Array.from({length:4},(_,k)=>i>>k&1).join("").includes("00")?"fail":"pass"),
  unit:"min",cadence:2,start:5};
const id="bp_"+"3".repeat(32);
const make=(t:TurnTable=table):Version=>({id,state:"published",plan:turnPlan(t),rev:1,createdAt:5,createdBy:"p",pins:{}});
function setup(flexible=false) {
  const cells=Array.from({length:4},(_,i):Cell=>({id:"cell_"+i,table}));
  const input=blankPool(cells);
  input.capacity=14;
  for(const [i,c] of input.cells.entries()) {
    c.amounts=[4,2];
    c.first=c.last=i>=2?2:1;
    if(flexible&&i>=2)c.last=3;
  }
  return {input,cells};
}

describe("independent occurrences on a common planning clock",()=>{
  it("keeps the original histories and identifies a real order for every slot maximum",()=>{
    const {input,cells}=setup();
    const r=solvePool(cells,input);
    expect(r.status).toBe("fits");
    expect(r.preferred).toBe(1);
    expect(r.points.map(score)).toEqual([
      {peak:16,end:5,orders:"1296"},{peak:14,end:5,orders:"864"},{peak:12,end:5,orders:"576"}]);
    const c=materialize(r,r.points[1]);
    expect(c.load).toEqual([8,14,12,12,8]);
    expect(checkCalendar(c,14)).toEqual({pion:5,typescript:0});
    expect(c.rows[1].orders).toEqual([6,7,14,15]);
    for(let i=1;i<=c.end;i++){
      const proof=witness(cells,c,i);
      expect(proof.reduce((sum,row)=>sum+row.amount,0)).toBe(c.load[i-1]);
      for(const x of proof) {
        const row=c.rows.find(y=>y.id===x.id)!;
        expect(row.orders).toContain(x.order);
        expect(table.outcomes[x.order]).toBe("pass");
        expect(x.lane).toBe(x.order>>(x.turn-1)&1);
      }
    }
    expect(()=>witness(cells,c,0)).toThrow();
    expect(()=>checkCalendar({...c,load:[8,14,11,12,8]},14)).toThrow(/slot amounts/);
    expect(()=>checkCalendar({...c,peak:10},14)).toThrow(/summary/);
  });
  it("trades completion for local choice and honors a per-cell minimum",async()=>{
    const {input,cells}=setup(true);
    const r=solvePool(cells,input);
    expect(score(r.points[r.preferred])).toEqual({peak:14,end:6,orders:"1296"});
    expect(r.points.map(score)).toContainEqual({peak:14,end:5,orders:"864"});
    for(const c of input.cells)c.keep=6;
    const fixed=solvePool(cells,{...input,cells:input.cells.map(c=>({...c,last:c.first}))});
    expect(fixed).toMatchObject({status:"short",minimum:16});
    await expect(reservation(id,fixed,fixed.preferred)).rejects.toThrow(/within/);
    const only=solvePool(cells,input);
    expect(only.minimum).toBe(14);
    expect(only.points).toHaveLength(2);
    const copy=await reservation(id,only,only.preferred);
    expect(copy).toEqual(await reservation(id,solvePool(cells,{...input,cells:input.cells.reverse()}),only.preferred));
    expect(JSON.stringify(copy)).not.toMatch(/pion|typescript/i);
    const pro=JSON.stringify(poolObligations(only.input,copy.calendar));
    expect(pro).toContain("slot_6");
    expect(pro).not.toContain(id);
    expect(pro).not.toContain("cell_0");
  });
  it("never cuts a fixed request, a future outside branch or adds an unknown leaf",()=>{
    const t={...table,slots:3,fixed:[1],control:[3],outcomes:["unknown","pass","pass","fail"]} as TurnTable;
    const cells=poolCells(make(t).plan);
    const input=blankPool(cells);
    input.cells[0].amounts=[0,3];
    input.cells[0].first=input.cells[0].last=25;
    const r=solvePool(cells,input);
    const c=materialize(r,r.points[0]);
    expect(r.minimum).toBe(3);
    expect(c.rows[0].orders).toEqual([1,2]);
    expect(c.load.slice(24)).toEqual([3,3,3]);
    expect(witness(cells,c,1)).toEqual([]);
    expect(witness(cells,c,25)[0]).toMatchObject({turn:1,lane:1,amount:3});
    expect(()=>make({...t,allow:[0,1,2]})).toThrow(/passing/);
    expect(()=>make({...t,allow:[1,2,2]})).toThrow(/ascending/);
    expect(()=>make({...t,allow:[2,1]})).toThrow(/ascending/);
    expect(()=>make({...t,allow:[2]})).toThrow(/outside/);
    expect(()=>make({...table,allow:[6,7,14]})).toThrow(/outside/);
  });
  it("recomputes proposals and prevents a later study from restoring any excluded order",async()=>{
    const parent=make({...table,allow:[6,7,14,15]});
    const cells=poolCells(parent.plan);
    const r=solvePool(cells,blankPool(cells));
    const request=requestFor(await reservation(id,r,0));
    const v=await reserveVersion(parent,request);
    expect(poolCells(v.plan)[0].table.allow).toEqual([6,7,14,15]);
    expect(v.pool.calendar.orders).toBe("4");
    const release:Version={...parent,...v};
    const adjusted=structuredClone(release.plan);
    adjusted.policy.parallelism=1;
    adjusted.policy.attempts=1;
    adjusted.tasks[0].priorityMs=123;
    adjusted.tasks[0].durationMs+=11;
    expect(retainedPool(release,adjusted,{})).toEqual({pool:v.pool});
    expect(retainedPool(release,adjusted,{workflow:"another"})).toEqual({});
    for(const edit of ["order","duty","lane","goal","dependency"]){
      const changed=structuredClone(adjusted);
      if(edit==="order")changed.tasks.reverse();
      if(edit==="duty")changed.tasks[0].role="New team";
      if(edit==="lane")changed.tasks[0].turn!.table!.allow=[7];
      if(edit==="goal")changed.goal+=" rewritten";
      if(edit==="dependency")changed.tasks.at(-1)!.needs=[];
      expect(retainedPool(release,changed,{}),edit).toEqual({});
    }
    expect(v.plan.tasks[0].turn!.table!.outcomes).toEqual(table.outcomes);
    await expect(reserveVersion(parent,{...request,input:{...request.input,capacity:99}})).rejects.toThrow(/changed/);
    await expect(reserveVersion({...parent,state:"retired"},request)).rejects.toThrow(/active/);
    await expect(reserveVersion(make(),request)).rejects.toThrow(/changed/);
    await expect(inspectPool(parent,{show:"reserved"})).rejects.toThrow(/saved/);
    await expect(inspectPool(parent,{original:true,show:"draft",input:r.input})).rejects.toThrow(/tradeoff/);
    expect(await inspectPool({...parent,...v},{show:"reserved"})).toMatchObject({checks:{pion:4},total:1,orders:"4"});
  });
  it("distinguishes zero demand, missing readings and a choice outside the reserved family",async()=>{
    const source=make({...table,allow:[6,7,14,15]});
    const cells=poolCells(source.plan),input=blankPool(cells);
    input.cells[0].amounts=[0,1];
    const r=solvePool(cells,input);
    const p=await reservation(id,r,r.preferred);
    const project=startProject({id:"prj_"+"5".repeat(32),version:id,input:""},
      {plan:source.plan,at:1,actor:{type:"user",id:"reader"}});
    const read=()=>readPool(source.plan,project,p);
    expect(read()).toMatchObject({remaining:"4",reported:0,recordedPeak:0,possiblePeak:1});
    project.work.turn_1.turn={lane:0,evidence:"e1"};
    const reading=read();
    expect(reading.remaining).toBe("2");
    expect(reading.entries[0].observed).toEqual([0,null,null,null]);
    expect(reading.slots[0]).toMatchObject({recorded:0,reported:1,active:1,possible:0,reserved:1});
    project.work.turn_2.turn={lane:0,evidence:"e2"};
    expect(read).toThrow(/outside/);
  });
  it("stops with no recommendation on each deterministic work limit",()=>{
    const {input,cells}=setup(true);
    const r=solvePool(cells,input);
    for(const key of Object.keys(SEARCH_LIMITS)) {
      const x=frontier(r.menus,{...SEARCH_LIMITS,[key]:1});
      expect(x).toMatchObject({complete:false,points:[]});
    }
    const many:Cell[]=Array.from({length:12},(_,i)=>({id:"s"+i,table}));
    const budget=blankPool(many);
    for(const x of budget.cells){x.last=25;x.amounts=[1,2];}
    const a=solvePool(many,budget);
    expect(a.status).toBe("incomplete");
    expect(a.preferred).toBe(-1);
    expect(a.minimum).toBeUndefined();
    expect(a.points).toEqual([]);
  });
  it("keeps large integer counts and demands exact without constructing the joint language",()=>{
    const t:TurnTable={...table,slots:6,control:[],outcomes:Array(64).fill("pass")};
    const many:Cell[]=Array.from({length:16},(_,i)=>({id:"s"+i,table:t}));
    const input=blankPool(many);
    for(const [i,row] of input.cells.entries())row.amounts=[1_000_000_000-i,0];
    input.capacity=16_000_000_000;
    const r=solvePool(many,input);
    const c=materialize(r,r.points[0]);
    expect(c.orders).toBe("79228162514264337593543950336");
    expect(c.peak).toBe(15_999_999_880);
    expect(checkCalendar(c,input.capacity)).toEqual({typescript:6,pion:0});
  });
  it("requires explicit, unique row assignments with bounded whole inputs",()=>{
    const {cells,input}=setup();
    const [a,...rest]=input.cells;
    for(const invalid of [{id:"missing"},{id:rest[0].id},{keep:7},{amounts:[4,1,0]},{amounts:[-1,0]},
      {amounts:[.1,0]},{amounts:[1_000_000_001,0]},{first:2},{last:26},{accept:true}])
      expect(()=>solvePool(cells,{...input,cells:[{...a,...invalid},...rest]})).toThrow();
    expect(()=>solvePool(cells,{...input,capacity:42_000_000_001})).toThrow();
    expect(()=>solvePool(cells,{...input,cells:rest})).toThrow();
  });
});
