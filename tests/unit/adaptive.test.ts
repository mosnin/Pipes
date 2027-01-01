// @vitest-environment node
import {it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {adaptiveCooling,heatLoop} from "@/domain/studio/examples/heat-loop";
import {synthesize} from "@/domain/studio/adaptive/search";
import {follow} from "@/domain/studio/adaptive/observe";
import {prepare,children,limitsIn,type Band} from "@/domain/studio/adaptive/partition";
import {decimal} from "@/domain/studio/invariance/fraction";
import {duration} from "@/domain/studio/adaptive/duration";
import {book,component,stock,constant,read} from "@/domain/studio/examples/helpers";
import {pin,propose,restore} from "@/domain/studio/adaptive/record";
import {challenge} from "@/domain/studio/adaptive/replay";

const heat=()=>assemble(adaptiveCooling());
const design=()=>adaptiveCooling().adaptive;
const [east,west]=design().sensors.map(s=>s.path);

it("covers uncertain readings with three terminal decisions when no one command works",()=>{
  const p=synthesize(heat());
  expect(p).toMatchObject({status:"adaptive",depth:2,cost:3,leaves:3,external_action_authorized:false});
  expect(p.nodes.map(n=>n.id)).toEqual(["r","r0","r1","r10","r11"]);
  expect(p.nodes[0].test).toEqual({i:0,k:0,cost:2});
  expect(p.nodes[1].ranges[0].hi.toString()).toBe("91/100");
  expect(p.nodes[2].ranges[0].lo.toString()).toBe("89/100");
  expect(p.nodes[1].cell.lo.toString()).toBe("9/8");
  expect(p.nodes[3].cell.lo.toString()).toBe("11/10");
  expect(p.nodes[4].cell.hi.toString()).toBe("13/12");
  expect(p.fixed.possible).toBe(false);
  expect(p.fixed.lower).toEqual(["rate/hall.east.heat/upper"]);
  expect(p.fixed.upper).toEqual(["rate/coolant/upper"]);
  expect(p.margin!.n).toBeGreaterThan(0n);
  for(const n of p.nodes.filter(n=>!n.test)){
    expect(n.cell.command!.minus(p.tolerance).cmp(n.cell.lo)).toBe(1);
    expect(n.cell.command!.plus(p.tolerance).cmp(n.cell.hi)).toBe(-1);
  }
  const a=assemble(heatLoop());
  const fixed=synthesize(a,{sensors:[]});
  expect(fixed).toMatchObject({status:"fixed",depth:0,cost:0,leaves:1});
  expect(follow(fixed,[],100)).toMatchObject({status:"modeled",cost:0});
});

it("distinguishes an obstruction in the supplied family from a physical impossibility",()=>{
  for(const change of [{depth:1},{sensors:[]},{tolerance:.02},{horizon:2},
    {sensors:design().sensors.map(s=>({...s,error:.08}))}]){
    const p=synthesize(heat(),{...design(),...change});
    expect(p).toMatchObject({status:"unresolved",leaves:0,nodes:[],obstruction:{cell:{possible:false}}});
    expect(follow(p,[])).toMatchObject({status:"hold",reason:"no-policy"});
  }
});

it("requests the next reading only and enforces the full time to refresh",()=>{
  const p=synthesize(heat());
  expect(follow(p,[],.251)).toMatchObject({status:"hold",reason:"insufficient-time",visited:[]});
  expect(follow(p)).toMatchObject({status:"read",path:east,cost:0,nextCost:2});
  const first={path:east,value:.9,age:.1};
  const next={path:west,value:.9,age:.12};
  expect(follow(p,[first],.15)).toMatchObject({status:"modeled",cost:2,visited:["r","r0"]});
  const good={...first,value:.9000000000000001};
  expect(follow(p,[good])).toMatchObject({status:"read",path:west,cost:2,nextCost:1});
  const both=follow(p,[next,good],.13);
  expect(both).toMatchObject({status:"modeled",cost:3,visited:["r","r1","r10"],remaining:decimal(.13)});
  expect(follow(p,[next,good],.13000000000000003)).toMatchObject({status:"hold",reason:"insufficient-time",path:west});
  expect(follow(p,[{...good,age:.250001}])).toMatchObject({status:"hold",reason:"expired"});
  expect(follow(p,[{...first,value:.794999}])).toMatchObject({status:"hold",reason:"out-of-range"});
  expect(follow(p,[{...first,value:.795}])).toMatchObject({status:"modeled"});
  for(const bad of [[first,good],[{...first,value:Infinity}],[{...next,age:-1}],[{...first,path:"invalid"}]]){
    expect(()=>follow(p,bad)).toThrow();
  }
});

it("fails closed on bad sensors and does not replace mounted declarations",()=>{
  const a=heat(),s=design().sensors[0];
  for(const bad of [{path:"pump"},{path:"hall.east.heat"},{cuts:[.8]},{cuts:[1]},
    {cuts:[.95,.9]},{cuts:[.9,.9]},{drift:-1},{cost:.1},{error:-1},{cuts:[]}]){
    expect(()=>synthesize(a,{sensors:[{...s,...bad}]})).toThrow();
  }
  expect(()=>synthesize(a,{sensors:[s,s]})).toThrow(/same sensor/);
  expect(()=>synthesize(a,undefined,{stocks:[],outputs:[],inputs:[],settings:{}})).toThrow(/mounted/);
});

it("bounds the refresh interval on exact decimal ticks",()=>{
  const a=heat();
  const d=duration(prepare(a),{count:400,tick:.01});
  expect(d.trials.length).toBeLessThanOrEqual(11);
  expect(d.last!.plus(d.step)).toEqual(d.first);
  expect(d.last!.cmp(decimal(.25))).toBe(1);
  for(const t of d.trials){
    const p=synthesize(a,{...design(),horizon:Number((.01*t.index).toFixed(2))});
    expect(p.cost).toBe(t.cost);
    expect(p.leaves).toBe(t.leaves);
  }
  expect(duration(prepare(a),{tick:.01,count:2}).first).toBeNull();
  expect(duration(prepare(a,{...design(),depth:1}),{tick:.01,count:2}).last).toBeNull();
  expect(()=>duration(prepare(a),{tick:-1,count:4})).toThrow();
});

it("reuses a cached reading across thresholds and honors fractional equality at both ends",()=>{
  const b=book(1,.01,"hour",component("grid","Balancing","Track imbalance near a reserve.",
    [stock("reserve","Reserve",1,"kwh"),constant("load","Load",.5),constant("supply","Supply",.5),
      read("residual","Imbalance","supply - load")]));
  b.definitions[0].operating={stocks:[{path:"reserve",lo:0,hi:2}],inputs:[{path:"load",lo:0,hi:1}],
    outputs:[{path:"residual",lo:-.15,hi:.15}],tune:{path:"supply",lo:0,hi:1}};
  const a=assemble(b);
  const s={path:"load",cuts:[.25,.5,.75],cost:4,error:.02};
  const p=synthesize(a,{sensors:[s],depth:2,tolerance:.005});
  expect(p).toMatchObject({status:"adaptive",cost:4,leaves:4,depth:2,margin:decimal(0)});
  expect(p.nodes[0].test).toEqual({i:0,k:1,cost:4});
  for(const node of p.nodes.filter(n=>n.id.length===2))expect(node.test!.cost).toBe(0);
  expect(follow(p,[{path:"load",value:.5}])).toMatchObject({status:"modeled",cost:4,command:decimal(.375)});
  expect(synthesize(a,{sensors:[s],depth:2,tolerance:.005000000000000001}).status).toBe("unresolved");
});

it("matches exhaustive tree enumeration for competing measurement plans",()=>{
  for(const depth of [1,2,3])for(const error of [0,.01,.03])for(const costs of [[2,1],[1,3]]){
    const s=design().sensors.map((v,i)=>({...v,error,cost:costs[i],cuts:i?[.9]:[.87,.93]}));
    const a=heat(),d={...design(),depth,sensors:s};
    const p=synthesize(a,d),study=prepare(a,d);
    const walk=(bands:Band[],depth:number):[number,number][]=>{
      if(limitsIn(study,bands).possible)return [[0,1]];
      if(depth===0)return [];
      return children(study.sensors,bands).flatMap(f=>{
        const l=walk(f.left,depth-1),r=walk(f.right,depth-1);
        return l.flatMap(([i,m])=>r.map(([j,n]):[number,number]=>[f.cost+Math.max(i,j),m+n]));
      });
    };
    const best=walk(study.bands,depth).sort(([a,b],[c,d])=>(a-c)||(b-d))[0];
    expect([p.cost,p.leaves]).toEqual(best??[undefined,0]);
  }
});

it("independently simulates repeated changes with different integration steps",()=>{
  const a=heat(),s=prepare(a);
  const p=synthesize(a);
  const r=challenge(a,s,p,{input:"threshold",start:"upper",path:"coolant"});
  expect(r.original.first).toMatchObject({path:"coolant"});
  expect(r.original.first!.time).toBeGreaterThan(0);
  expect(r.adaptive.first).toBeUndefined();
  expect(Math.max(...r.original.values)).toBeGreaterThan(48);
  expect(Math.max(...r.adaptive.values)).toBe(48);
  expect(r.times).toHaveLength(129);
  expect(r.phases.map(i=>i.id)).toEqual(["r0","r10","r11","r0","r0","r11","r10","r0"]);
  expect(r.adaptive.drift).toBeLessThan(.0001);
  expect(r.original.drift).toBeLessThan(.0001);
  expect(r.phases.every(t=>p.nodes.find(v=>v.id===t.id)!.cell.command===t.command)).toBe(true);
  expect(()=>challenge(a,s,p,{input:"high",start:"initial",path:"pump"})).toThrow();
  for(const input of ["high","low","threshold"] as const){
    for(const start of ["upper","lower","initial"] as const){
      expect(challenge(a,s,p,{input,start}).adaptive.first).toBeUndefined();
    }
  }
});
it("binds a replay to the reviewed design, source and result and saves no command",async()=>{
  const a=heat(),design={...a.book.adaptive!,horizon:.5};
  const p=synthesize(a,design);
  const f=await pin(a,p);
  expect(f.expected).toMatch(/^fmp_[a-f0-9]{64}$/);
  expect((await restore(a,JSON.stringify(f))).policy).toEqual(p);
  expect(JSON.stringify(f)).not.toContain("command");
  for(const change of [{expected:"fmp_"+"a".repeat(64)},{external_action_authorized:true},
    {design:a.book.adaptive},{source:"fs_"+"a".repeat(64)},{command:1.2},{nodes:p.nodes}]){
    await expect(restore(a,JSON.stringify({...f,...change}))).rejects.toThrow();
  }
  const next=await propose(a,f);
  expect(next.book.adaptive).toEqual(design);
  expect(next.controls.get("pump")).toBe(1.5);
  expect(a.book.adaptive!.horizon).toBe(.25);
  await expect(restore(next,JSON.stringify(f))).rejects.toThrow(/version/);
  await expect(propose(a,{...f,design:{...design,depth:1}})).rejects.toThrow(/again/);
  const bad=await pin(a,synthesize(a,{...design,depth:1}));
  await expect(propose(a,bad)).rejects.toThrow(/no covering/);
});
