import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {balance,example} from "@/domain/studio/examples";
import {book,carry,component,constant,flow,outside,read,stock,wire} from "@/domain/studio/examples/helpers";
import {complexity,project} from "@/domain/studio/continuous/model";
import {reach} from "@/domain/studio/continuous/solver";
import {certify,verify} from "@/domain/studio/continuous/record";
import {play} from "@/domain/studio/continuous/play";
import {band,divide,dot,exponential,inside,ladder,minus,multiply,norm,unit,zero,one} from "@/domain/studio/continuous/algebra";
import {decimal,Q} from "@/domain/studio/invariance/fraction";
import {exact,finite} from "@/domain/studio/continuous/output";

const reg=assemble(example("regulator")),frame=assemble(example("drift"));
const settings={gain:8.926219649139105},inputs=["east","west"].map(r=>({path:r+".monitor.start",lo:-.55,hi:.25}));
const r={duration:24,settings,inputs,targets:["east","west"].map(r=>({path:r+".queue.offset",hi:1.5}))};
const o={duration:6.3,settings:{"left.spin":1,"left.x.decay":0,"left.y.decay":0},starts:[{path:"left.y.error",lo:.99,hi:1}],targets:[{path:"left.x.error",hi:.96,lo:-.96}]};
const d={duration:12,rates:["left","right"].map(k=>({state:k+".x.error",rate:1})),targets:["left.x","left.y","right.x","right.y"].map((k,i)=>({path:k+".error",hi:[.82,.45,.78,.55][i]}))};

const spin={...o,duration:12.566370614359172,intervals:4};
const sequence=assemble(book(6,.1,"s",component("room","Two integrated loads","Check coupled accumulators with one shared initial condition.",
  [constant("seed","Held amount",3,"kg"),constant("speed","Flow rate",1,"1/s"),
    stock("x","Scale","seed","kg"),stock("y","Counter","x","kg"),outside(),
    flow("add","Add","seed * speed","kg/s"),flow("copy","Copy","x * speed","kg/s"),
    read("delta","Difference","x - seed","kg")],
  [...carry("outside","add","x"),...carry("outside","copy","y"),wire("seed","add"),wire("speed","add"),
    wire("x","copy"),wire("speed","copy"),wire("x","delta"),wire("seed","delta")])));

describe("continuous envelopes",()=>{
  it("does not certify a sample alias, then supplies the missing reversal",()=>{
    const v=reach(frame,spin);
    expect(v.status).toBe("inconclusive");
    expect(v.checks[0].points.every(p=>!p.possible.length)).toBe(true);
    expect(v.checks[0].open).toBe(4);
    expect(v.checks[0].firstViolation).toBeNull();
    const f=reach(frame,{...spin,intervals:8});
    expect(f.status).toBe("violation");
    const c=f.checks[0];
    expect(c.firstViolation).toMatchObject({i:1,side:"low",outside:true,set:[{kind:"initial",value:"1"}]});
    expect(Number(c.trough.atMost)).toBeCloseTo(-1,13);
    expect(Number(c.peak.atLeast)).toBeCloseTo(1,13);
    expect(play(frame,f,{driver:"first"}).readings[0].first).toBe(1);
  });
  it("holds an installed parameter once, preserves dependent initialization and then injects the offsets",()=>{
    const v=reach(sequence,{duration:4,intervals:16,inputs:[{path:"seed",lo:-1,hi:3}],
      starts:[{path:"x",lo:-.5,hi:.5}],targets:[{path:"x",hi:15.5},{path:"y",lo:-16,hi:42},{path:"delta",hi:12.5},{path:"seed",lo:-1,hi:3}]});
    expect(v.checks[0].status).toBe("safe");
    expect(v.checks[0].peak.atLeast).toBe("15.5");
    expect(v.checks[1].points[0]).toMatchObject({low:"-1",high:"3"});
    // y = s + (s+e)t + 0.5 s t²
    expect(v.checks[1].peak.atLeast).toBe("41");
    expect(v.checks[1].trough.atMost).toBe("-15");
    expect(v.checks[2].peak.atLeast).toBe("12.5");
    expect(v.checks[3]).toMatchObject({allTime:"safe",low:"-1",high:"3"});
    expect(play(sequence,v,{driver:"trough",target:1}).readings.map(q=>q.low)).toEqual(["-5.5","-15","-4.5","-1"]);
  });
  it("separates exact cancellation, small residuals, shared amplification and two independent loads",()=>{
    const channel="weather";
    const coupled=(rate:number,name=channel)=>reach(reg,{duration:6,intervals:128,settings:{gain:5,"east.queue.start":0},
      targets:[{path:"request",lo:-.000006,hi:.000006}],
      rates:[{state:"east.monitor.offset",rate:1,channel},{state:"west.monitor.offset",rate,channel:name}]}).checks[0];
    expect(coupled(-1)).toMatchObject({allTime:"safe",low:"0",high:"0",inactive:["weather"],reserve:{unrestricted:true}});
    const v=coupled(-.999999);
    expect(v.status).toBe("safe");
    expect(v.inactive).toEqual([]);
    expect(Number(v.peak.atLeast)).toBeGreaterThan(.0000044);
    const amplified=coupled(1),separate=coupled(-1,"other");
    expect(amplified.status).toBe("violation");
    expect(amplified.peak.atLeast).toBe(separate.peak.atLeast);
    expect(Number(amplified.peak.atLeast)).toBeCloseTo(Number(v.peak.atLeast)*2e6,9);
  });
  it("separates a safe horizon from a later violation in two interacting regions",()=>{
    const x=reach(reg,r);
    expect(x.status).toBe("safe");
    expect(x.allTime).toBe("inconclusive");
    expect(Number(x.checks[0].high)).toBeLessThan(1.5);
    expect(Number(x.checks[0].peak.atLeast)).toBeGreaterThan(1.48);
    const y=reach(reg,{...r,duration:26});
    expect(y.status).toBe("violation");
    expect(y.checks[0].firstPossible).toBe(247);
    expect(y.checks[0].firstViolation).toMatchObject({i:248,time:"25.1875",side:"high"});
    const f=play(reg,y,{driver:"first"});
    expect(f.readings.map(v=>v.first)).toEqual([248,248]);
    expect(Number(f.readings[0].low)).toBeGreaterThan(1.56);
  });
  it("reverses lag order before forward replay, sizes a common scale and checks all future blocks",()=>{
    const v=reach(frame,d);
    const [x,y,z,t]=v.checks;
    expect([x,y,z,t].map(c=>c.allTime)).toEqual(["violation","safe","safe","safe"]);
    expect(x.firstViolation).toMatchObject({i:81,side:"high",time:"3.796875"});
    expect(x.peak.schedule).toHaveLength(3);
    expect(x.peak.schedule[0].from).toBe(0);
    expect(x.peak.schedule.at(-1)?.until).toBe(256);
    expect(Number(x.reserve!.safeThrough)).toBeGreaterThan(.9824695);
    expect(Number(x.reserve!.failsAbove)).toBeLessThan(.982471);
    const high=play(frame,v,{driver:"threshold",scale:.982471});
    expect(high.readings[0].first).toBe(256);
    expect(Number(high.readings[0].low)).toBeGreaterThan(.82);
    expect(high.readings[2].high).toBe("0");
    const lo=play(frame,v,{driver:"threshold",scale:.9824695});
    expect(lo.readings[0].first).toBeNull();
    expect(Number(lo.readings[0].high)).toBeLessThan(.82);
    expect(Number(t.tail.extension!.radius)).toBeLessThan(.000005);
    expect(t.tail.dimension).toBe(2);
    expect(()=>play(frame,v,{driver:"threshold",scale:-.01})).toThrow(/multiplier/);
    expect(()=>play(frame,v,{target:1})).toThrow(/No crossing/);
  });
  it("distinguishes no input, no feasible input and an exact inclusive endpoint",()=>{
    const settings={seed:0};
    const plan={duration:4,intervals:4,settings,rates:[{state:"x",rate:2}],targets:[{path:"x",lo:-8,hi:8}]};
    const c=reach(sequence,plan).checks[0];
    expect(c).toMatchObject({status:"safe",allTime:"inconclusive",low:"-8",high:"8",reserve:{safeThrough:"1",failsAbove:"1"}});
    const v=reach(sequence,{...plan,targets:[{path:"x",lo:1}]});
    expect(v.checks[0]).toMatchObject({status:"violation",firstViolation:{i:0},reserve:{failsAtZero:true,safeThrough:null}});
    expect(play(sequence,v,{driver:"first"}).i).toBe(0);
    const w=reach(sequence,{...plan,rates:[]});
    expect(w.checks[0]).toMatchObject({status:"safe",allTime:"safe",reserve:null});
    expect(()=>play(sequence,w,{driver:"threshold"})).toThrow(/threshold/);
  });
  it("covers negative-side thresholds and superposes shared held inputs and arbitrary signed rates",()=>{
    const plan={duration:4,intervals:16,inputs:[{path:"seed",lo:1,hi:3}],starts:[{path:"x",lo:-.25,hi:1}],
      rates:[{state:"x",rate:-2}],targets:[{path:"x",lo:-7.25,hi:30}]};
    const v=reach(sequence,plan);
    expect(v.checks[0]).toMatchObject({status:"safe",low:"-3.25",high:"24",reserve:{safeThrough:"1.5",failsAbove:"1.5",limitingCell:{side:"low"}}});
    expect(play(sequence,v,{driver:"threshold",scale:1.5001}).readings[0].first).toBe(16);
    expect(play(sequence,v,{driver:"threshold",scale:1.5}).readings[0].first).toBeNull();
  });
  it("recomputes exported claims against the same release and refuses stale, repeated or altered fields",async()=>{
    const {receipt}=await certify(frame,{...spin,intervals:8});
    const source=JSON.stringify(receipt);
    expect((await verify(frame,source)).receipt).toEqual(receipt);
    expect((await verify(frame,JSON.stringify(receipt,null,2))).receipt).toEqual(receipt);
    await expect(verify(reg,source)).rejects.toThrow(/revision/);
    await expect(verify(frame,source.replace('"checks":','"checks":[],"checks":'))).rejects.toThrow(/fresh/);
    await expect(verify(frame,source.replace('"violation"','"safe"'))).rejects.toThrow(/fresh/);
    await expect(verify(frame,JSON.stringify({...receipt,plan:{...receipt.plan,duration:1}}))).rejects.toThrow(/fresh/);
  });
  it("fails closed on nonlinear, unresolved, duplicate, malformed and over-budget requests",()=>{
    const a=assemble(balance("Reservoir"));
    for(const bad of [
      {intervals:5},{intervals:8192},{duration:0},{target:"unset"},{targets:[]},{targets:[{path:"x"}]},
      {settings:{unresolved:0}},{settings:{seed:1},inputs:[{path:"seed",lo:1,hi:2}]},
      {starts:[{path:"seed",lo:0,hi:1}]},{targets:[{path:"x",lo:0},{path:"x",hi:3}]},
      {rates:[{state:"x",rate:0}]},{rates:[{state:"x",rate:1},{state:"x",rate:2}]},
      {inputs:[{path:"speed",lo:0,hi:2}]},{inputs:[{path:"seed",lo:1,hi:2},{path:"seed",lo:1,hi:3}]}])
      expect(()=>project(sequence,{duration:1,targets:[{path:"x",hi:3}],...bad})).toThrow();
    expect(()=>reach(a,{duration:1,inputs:[{path:"duration",lo:1,hi:3}],targets:[{path:"level",lo:0}]})).toThrow(/fixed nonzero/);
    expect(()=>reach(a,{duration:1e-55,targets:[{path:"level",lo:0}]})).toThrow(/resolvable/);
    expect(complexity(40,8,32,16,4096).total).toBeGreaterThan(14_000_000);
  });
});


describe("agent paging and bounded refinement",()=>{
  it("records and verifies every refinement even when the coarse readings look fine",async()=>{
    const r=await certify(frame,spin,6);
    expect(r.receipt.search).toMatchObject({start:4,refinements:6,stop:"resolved",
      passes:[{intervals:4,status:"inconclusive"},{intervals:8,status:"violation"}]});
    expect(r.receipt.search.total).toBe(r.receipt.search.passes.reduce((t,p)=>t+p.work,0));
    const y=(await verify(frame,JSON.stringify(r.receipt))).review;
    const dense=play(frame,y,{driver:"first",detail:true});
    expect(dense).toMatchObject({gridIndex:1,i:64});
    expect(Number(dense.readings[0].series[32].low)).toBeCloseTo(-Math.SQRT1_2,13);
    expect(dense.readings[0].first).toBe(53);
    await expect(certify(frame,spin,12)).rejects.toThrow(/10 extra/);
    await expect(verify(frame,JSON.stringify({...r.receipt,search:{...r.receipt.search,passes:[]}}))).rejects.toThrow(/fresh/);
  });
  it("brackets the earliest crossing of a continuous rotation and records the stop reason",async()=>{
    const oracle=Math.asin(.96);
    const {review,receipt}=await certify(frame,spin,10,.015);
    expect(receipt.search.stop).toBe("tolerance");
    expect(Number(review.earliest!.from)).toBeLessThanOrEqual(oracle);
    expect(Number(review.earliest!.by)).toBeGreaterThanOrEqual(oracle);
    expect(Number(review.earliest!.width)).toBeLessThan(.015);
    expect((await verify(frame,JSON.stringify(receipt))).receipt).toEqual(receipt);
    expect((await certify(frame,spin,1,.0001)).receipt.search.stop).toBe("requested");
    await expect(certify(frame,spin,0,.1)).rejects.toThrow(/tolerance/);
  },25000);
  it("pages the right driver and rejects stale or mismatched parameters",async()=>{
    const {inspectContinuous}=await import("@/domain/studio/continuous/agent");
    const get=(q:object,offset=0,limit=8)=>inspectContinuous(frame,q,offset,limit);
    expect(await get({show:"cases"},0,1)).toMatchObject({next:1,items:[["rates","Acceleration errors",4]]});
    expect(await get({show:"stocks"},0,2)).toMatchObject({total:4,next:2});
    expect(await get({show:"plan",case:"alias"})).toMatchObject({clock:"s",plan:{intervals:4}});
    const study={case:"alias",refinements:3};
    const result=await get(study);
    expect(result).toMatchObject({status:"violation",passes:2,clock:"s",intervals:8,external_action_authorized:false});
    if(!("expected" in result))throw Error("Missing identity");
    const id={...study,expected:result.expected};
    expect(await get({...id,show:"bounds"})).toMatchObject({firstPossible:0,firstViolation:1});
    expect(await get({...id,show:"windows"},2,3)).toMatchObject({total:8,next:5});
    expect(await get({...id,show:"points"},0,40)).toMatchObject({total:9,next:8});
    expect(await get({...id,show:"passes"})).toMatchObject({total:2});
    expect(await get({...id,show:"turns"})).toMatchObject({until:1,driver:"first",total:0});
    expect(await get({...id,show:"play"})).toMatchObject({until:1,side:"low"});
    expect(await get({...id,show:"end"})).toMatchObject({total:4});
    expect(await get({...id,show:"series",detail:true},63,2)).toMatchObject({until:64,total:65,items:[{i:63},{i:64}]});
    expect(await get({...id,show:"set"})).toMatchObject({total:1,items:[{value:"1"}]});
    await expect(get({...study,show:"play"})).rejects.toThrow(/expected/);
    await expect(get({...id,case:"rates"})).rejects.toThrow(/changed/);
    await expect(get({...id,refinements:0})).rejects.toThrow(/changed/);
    for(const bad of [{case:"fake"},{save:true},{plan:d,case:"rates"},{show:"stocks",expected:id.expected},
      {show:"windows",scale:1},{show:"play",target:7,expected:id.expected,case:"alias"},
      {show:"bounds",driver:"threshold"},{show:"end",observe:0}]){
      await expect(get(bad)).rejects.toThrow();
    }
  },20000);
});

it("matches the shareable numeric ledgers without disclosing system paths or schedules",async()=>{
  const {readFileSync}=await import("node:fs");
  const {metrics}=await import("@/domain/studio/continuous/metrics");
  const {presets}=await import("@/domain/studio/continuous/examples");
  const {inspectContinuous}=await import("@/domain/studio/continuous/agent");
  for(const [a,key,name,rounds,maxGap] of [
    [frame,"alias","alias",0,undefined],[frame,"alias","refined",10,.015],
    [reg,"long","long",10,.03],[reg,"short","short",0,undefined],
    [reg,"opposite","opposite",0,undefined],[frame,"rates","rates",0,undefined]
  ] as const){
    const request=presets(a).find(x=>x.key===key)!.plan;
    const {receipt}=await certify(a,request,rounds,maxGap);
    const value=metrics(receipt),data=JSON.stringify(value);
    expect(data).not.toMatch(/east|west|left|right|weather|schedule|expected|source|case|fs_|fcont_/);
    expect(data).toBe(readFileSync("connectors/mlflow/examples/continuous-"+name+".json","utf8").trim());
    if(!rounds)expect(await inspectContinuous(a,{case:key,expected:receipt.expected,show:"metrics"})).toMatchObject({packet:value});
  }
},45000);

describe("outward arithmetic",()=>{
  it("encloses all endpoint combinations with independent rational comparisons",()=>{
    for(let j=1;j<=67;j++){
      const a=new Q(BigInt(j-33),BigInt(j)),b=new Q(BigInt(26-j),BigInt(2*j+3));
      const x=band(a),y=band(b);
      const cases=[[minus(x,y),a.minus(b)],[multiply(x,y),a.times(b)],[divide(x,7n),a.over(decimal(7))],
        [dot([x,y],[y,x]),a.times(b).times(decimal(2))]] as const;
      for(const [[l,u],v] of cases){
        expect(l*v.d<=v.n*unit).toBe(true);
        expect(u*v.d>=v.n*unit).toBe(true);
      }
    }
    expect(exact(-(unit>>3n))).toBe("-0.125");
    expect(finite(new Q(3n,625n))).toBe("0.0048");
    expect(finite(decimal(2.3e-7))).toBe("0.00000023");
  });
  it("preserves structural zeros, exact nilpotent powers and large clock scaling",()=>{
    const a=[[zero,zero],[one,zero]];
    const s=exponential(a,band(decimal(8)));
    expect(s.e[1][0]).toEqual(band(decimal(8)));
    expect(s.f[1][0]).toEqual(band(decimal(32)));
    expect(inside(a,one)[0]).toEqual([unit,0n]);
    expect(norm(s.e)).toBe(9n*unit);
    expect(()=>ladder(a,one,7)).toThrow(/power/);
    expect(()=>exponential(a,band(decimal(1e6)))).toThrow(/coarse/);
  });
});
