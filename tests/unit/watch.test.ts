import { explore } from "@/domain/studio/states";
import { assemble } from "@/domain/studio/assemble";
import { sorter, carousel } from "@/domain/studio/examples/sorter";
import { instruments,plant } from "@/domain/studio/watch/plant";
import { price,addView } from "@/domain/studio/watch/price";
import { expect,it } from "vitest";
import { check } from "@/domain/studio/watch/check";
import { audit } from "@/domain/studio/watch/policy";
import { limits,type Plant } from "@/domain/studio/watch/plant";
import { verifies } from "@/domain/studio/watch/solve";

const blank={events:[],fields:[]};
const line=(a:number,to:number)=>({action:a,to});
function bench():Plant{
  const active=(...out:{action:number;to:number}[])=>({goal:false,unsafe:false,terminal:false,out});
  return {
    fields:["motor.phase"],
    actions:["left","right","resetLeft","resetRight"].map((id,i)=>({id,external:i<2})),
    positions:[
      {...active(line(0,1),line(1,2)),goal:true},
      active(line(2,0)),active(line(3,0))
    ],values:[["idle"],["hot"],["cold"]]
  };
}

it("requires a common command, protects outside moves and accepts either an event or a state reading",()=>{
  const p=bench();
  const no=check(p,blank);
  expect(no.status).toBe("impossible");
  if(no.status!=="impossible")return;
  expect(no.arena.nodes[1].reason).toBe("conflict");
  expect(no.arena.nodes[1].possible).toEqual([1,2]);
  no.partition.loss[1]=1;
  expect(verifies(no.arena,no.partition)).toBe(false);
  for(const view of [{events:["right"],fields:[]},{events:[],fields:p.fields}]){
    const x=check(p,view);
    expect(x.status).toBe("ready");
    if(x.status!=="ready")return;
    expect(x.review).toMatchObject({pairs:3,worst:1,initial:0,outcomes:4});
    expect(x.device.memory.map(s=>s.command)).toEqual([null,"resetLeft","resetRight"]);
    const bad=structuredClone(x.device);
    bad.memory[1].command="resetRight";
    expect(audit(p,bad)).toBeUndefined();
    x.device.memory[0].on.pop();
    expect(audit(p,x.device)).toBeUndefined();
    x.partition.pick[1]=-1;
    expect(verifies(x.arena,x.partition)).toBe(false);
  }
});

it("clears an obligation when every path visits on its own turn and rejects an optional stall",()=>{
  const p=bench();
  p.positions[1].goal=true;
  p.positions[1].out=[line(0,2)];
  p.positions[2].out=[line(1,1)];
  const x=check(p,blank);
  expect(x.status).toBe("ready");
  if(x.status!=="ready")return;
  expect(x.arena.nodes[1].possible).toEqual([1,2]);
  expect(x.arena.nodes[1].pending).toEqual([2]);
  expect(x.arena.nodes[2].possible).toEqual([1,2]);
  expect(x.arena.nodes[2].pending).toEqual([]);
  expect(x.review.worst).toBe(1);
  p.positions[2].out.push(line(0,2));
  expect(audit(p,x.device)).toBeUndefined();
  expect(check(p,blank).status).toBe("impossible");
});

it("rejects a wrong terminal, a hazard, a deadlock and a truncated search",()=>{
  const p=bench();
  const read={fields:p.fields,events:[]};
  p.positions[2].terminal=true;
  expect(check(p,read).status).toBe("impossible");
  p.positions[2].goal=true;
  expect(check(p,read).status).toBe("ready");
  p.positions[2].unsafe=true;
  expect(check(p,read).status).toBe("impossible");
  p.positions[2].unsafe=false;
  p.positions[2].terminal=false;
  p.positions[2].out=[];
  expect(check(p,read).status).toBe("impossible");
  for(const field of Object.keys(limits)){
    expect(check(bench(),read,{...limits,[field]:0}).status,field).toBe("unknown");
  }
});

it("selects two early readings across reused sensors and remembers them after both clear",()=>{
  const g=explore(assemble(sorter()));
  expect(g.nodes.length).toBe(9);
  const p=plant(g,"clear");
  const items=instruments(p).map(i=>({...i,cost:i.id==="drive"?9:2}));
  expect(items).toHaveLength(7);
  const plan=price(p,blank,items);
  expect(plan).toMatchObject({status:"minimum",lower:4,otherTies:0,selected:{cost:4,memory:9,worst:2}});
  const view=addView(blank,items,plan.selected!.mask);
  expect(view).toEqual({fields:["station.column","station.row"],events:[]});
  const x=check(p,view);
  expect(x.status).toBe("ready");
  if(x.status!=="ready")return;
  expect(x.review).toMatchObject({pairs:9,outcomes:12,initial:0});
  // The four route decisions all see the same empty lamps on this tick.
  const memory=x.device.memory;
  const moves=memory.filter(s=>s.command==="advance");
  expect(moves).toHaveLength(4);
  expect(new Set(moves.map(c=>memory[c.on[0].to].command)).size).toBe(4);
  expect(moves.every(c=>c.on[0].reading.values.every(v=>v==="empty"))).toBe(true);
  expect(price(p,blank,items.filter(i=>i.kind==="event"))).toMatchObject({status:"minimum",lower:6,otherTies:3});
  expect(price(p,blank,items.slice(0,3),{cases:1,work:10000}).status).toBe("unknown");
  expect(price(p,blank,items.filter(i=>i.id==="station.column")).status).toBe("impossible");
  expect(()=>price(p,view,items)).toThrow(/fixed or optional/);
});

it("cycles a three-pocket carousel without a position sensor or a common visit time",()=>{
  const p=plant(explore(assemble(carousel())),"service");
  const x=check(p,blank);
  expect(x.status).toBe("ready");
  if(x.status!=="ready")return;
  const visited=x.origin.slice(1).map(i=>x.arena.nodes[i]);
  expect(visited.every(s=>s.possible.length===3)).toBe(true);
  expect(new Set(visited.map(s=>s.pending.join(","))).size).toBeGreaterThan(1);
  expect(x.device.memory[0].on.map(b=>b.reading.event)).toEqual(["#tick"]);
  expect(x.device.memory.slice(1).every(r=>r.on.every(b=>!b.reading.values.length))).toBe(true);
  expect(x.review.worst).toBeLessThanOrEqual(4);
  expect(new Set(x.device.memory.map(m=>m.command)).size).toBe(3);
  for(const command of ["drive.swing_left","drive.swing_right"]){
    const memory=[x.device.memory[0],{command,on:[{reading:{event:command,values:[]},to:1}]}];
    expect(audit(p,{...x.device,memory})).toBeUndefined();
  }
});
