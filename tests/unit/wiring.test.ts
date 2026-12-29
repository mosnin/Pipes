// @vitest-environment node
import {readFileSync} from "node:fs";
import {circuits,returns} from "@/domain/studio/wiring/circuits";
import {wiringProof} from "@/domain/studio/wiring/lean";
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {coolingYard} from "@/domain/studio/examples/cooling-yard";
import {book,component,constant,input,measure,mount,output,read,wire} from "@/domain/studio/examples/helpers";
import {explain,forcing} from "@/domain/studio/wiring/explain";
import {space} from "@/domain/studio/wiring/space";
import {defaults,ports,prepare} from "@/domain/studio/wiring/compile";
import {compute,planStudy} from "@/domain/studio/wiring/study";
import {certify,draft,exportStudy,preview,reopen,save,starting} from "@/domain/studio/wiring/record";
import {inspect} from "@/domain/studio/wiring/agent";

function brute(m:boolean[][],share:boolean[]){
  const all:number[][]=[];
  function visit(path:number[]){
    if(path.length===m.length){all.push(path);return;}
    m[path.length].forEach((yes,j)=>{if(yes&&(share[j]||!path.includes(j)))visit([...path,j]);});
  }
  visit([]);
  return all;
}

it("indexes labelled assignments, repeated broadcasts and smallest bottlenecks",()=>{
  let state=108947;
  const pick=(n:number)=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%n;
  for(let k=0;k<200;k++){
    const n=1+pick(5),r=1+pick(5);
    const matrix=Array.from({length:r},()=>Array.from({length:n},()=>!!pick(2)));
    const broadcast=Array.from({length:n},()=>pick(3)===0);
    const all=brute(matrix,broadcast),s=space(matrix,broadcast);
    expect(s.total).toBe(all.length);
    expect(s.support).toEqual(matrix.map((row,i)=>row.map((_,j)=>all.filter(a=>a[i]===j).length)));
    all.forEach((a,i)=>{expect(s.rank(a)).toBe(i);expect(s.layout(i)).toEqual(a);});
    if(all.length){
      expect(s.shortage).toBeNull();
      const use=all[pick(all.length)];
      const options=Array.from({length:1<<r},(_,mask)=>use.flatMap((_,i)=>mask&(1<<i)?[i]:[]))
        .filter(pins=>all.filter(a=>pins.every(i=>a[i]===use[i])).length===1).sort((a,b)=>a.length-b.length);
      const optimal=options.filter(x=>x.length===options[0].length);
      expect(forcing(matrix,broadcast,use)).toEqual({pick:optimal[0],count:optimal.length,
        required:optimal[0].filter(i=>optimal.every(pins=>pins.includes(i)))});
    }
    else{
      const {targets,sources,missing}=s.shortage!;
      expect(sources).toEqual(broadcast.flatMap((_,j)=>targets.some(i=>matrix[i][j])?[j]:[]));
      expect(sources.some(j=>broadcast[j])).toBe(false);
      expect(targets.length-sources.length).toBe(missing);
      expect(missing).toBeGreaterThan(0);
      for(let k=1;k<1<<r;k++){
        const sub=matrix.filter((_,i)=>k&(1<<i));
        if(sub.length<targets.length)expect(brute(sub,broadcast).length).toBeGreaterThan(0);
      }
    }
  }
});

it("seeks directly to the final permutation and broadcast without enumeration",()=>{
  const flags=Array(12).fill(true);
  const m=Array.from({length:12},()=>flags);
  const exact=space(m,flags.map(()=>false)),fan=space(m,flags);
  expect(exact.total).toBe(479001600);
  expect(exact.layout(exact.total-1)).toEqual(Array.from({length:12},(_,i)=>11-i));
  expect(fan.total).toBe(12**12);
  expect(fan.rank(Array(12).fill(11))).toBe(fan.total-1);
  expect(fan.support[11][0]).toBe(12**11);
  expect(()=>exact.rank(Array(12).fill(0))).toThrow();
  expect(()=>fan.layout(fan.total)).toThrow();
  expect(()=>space([...m,flags],flags)).toThrow();
});

function nested(){
  return book(2,.1,"hour",
    component("root","Machine","Twin units",[mount("a","A","stage"),mount("b","B","stage")]),
    component("stage","Stage","Relay",[mount("box","Box")]),
    component("box","Assembly","Control",[mount("sensor","Sensor"),mount("unit","Drive")]),
    component("sensor","Emitter","Source",[constant("v","Signal",1) ],[],[output("out","Signal","v"),output("alt","Output","v")]),
    component("unit","Drive","Load",[constant("x","Signal",0),read("y","Readout","2 * x")],[],
      [input("in","Signal","x"),output("out","Output","y")],[measure("Voltage","y","end",{max:2})]));
}

it("isolates every shared ancestor and leaves sibling instances unchanged",()=>{
  const model=assemble(nested()),scope="a.box";
  const request={...defaults(model,scope),sources:["sensor.out"]};
  const before=JSON.stringify(model.book),plan=prepare(model,request);
  const after=plan.build(0);
  expect(after.book.definitions.length).toBe(model.book.definitions.length+2);
  expect(ports(after,scope).targets[0].blocked).toBe("Connected");
  expect(ports(after,"b.box").targets[0].blocked).toBeUndefined();
  expect(JSON.stringify(model.book)).toEqual(before);
  expect(compute(model,request).candidates[0]).toMatchObject({tested:4,status:"pass"});
  expect(compute(model,{...request,sources:["unit.out"]}).candidates[0].status).toBe("invalid");
  expect(()=>prepare(model,{...request,sources:["sensor.out","sensor.alt"]})).toThrow(/aliases/);
  expect(()=>prepare(model,{...request,loads:[{"a.box.unit.x":2}]})).toThrow(/override/);
});

it("protects public inputs, existing wires and occurrence settings",()=>{
  const scope="a.box";
  for(const reason of ["Exposed to parent","Connected","Instance setting"]){
    const b=nested();
    if(reason==="Exposed to parent")b.definitions[2].ports.push(input("pin","Socket","unit.in"));
    if(reason==="Connected")b.definitions[2].links.push(wire("sensor.out","unit.in"));
    if(reason==="Instance setting")b.definitions[2].parts[1]=mount("unit","Drive","unit",{x:1});
    const a=assemble(b);
    expect(ports(a,scope).targets[0].blocked).toEqual(reason);
    expect(()=>prepare(a,{scope,sources:["sensor.out"],targets:["unit.in"]})).toThrow(reason);
  }
});

it("reports shortages, legal-but-unusable pairs, incompatible units and contradictory locks",()=>{
  const a=assemble(coolingYard()),q=starting(a);
  const held=compute(a,{...q,lock:[[0,3],[1,3]]});
  expect(held.summary).toMatchObject({total:0,sampled:0,best:null});
  expect(held.shortage).toEqual({targets:[0,1],sources:[3],missing:1});
  expect(held.original).toBeNull();
  const single=prepare(a,{...q,lock:[[0,3]]});
  expect(single.constraints[0][0]).toBe("unit");
  expect(single.constraints[0][4]).toBe("fixed");
  expect(single.matches.support[1][3]).toBe(0);
  expect(single.constraints[1][3]).toBeNull();
  expect(prepare(a,{...q,lock:[[0,3],[1,3]],broadcast:[3]}).matches.total).toBe(18);
  for(const change of [{lock:[[0,0]]},{broadcast:[6]},{broadcast:[3,3]},{exclude:[[6,1]]},
    {lock:[[1,4]],exclude:[[1,4]]},{lock:[[1,4],[1,5]]},{limit:129},{loads:[{"east.load":Infinity}]},
    {objective:{reading:6,direction:"min"}},{sources:[]},{sources:["unit.unknown"]},{start:36}])
    expect(()=>planStudy(a,{...q,...change})).toThrow();
});

it("groups rotations, identifies two shortest returns, traces a self-loop and distinguishes open chains",()=>{
  const e=(id:string,from:string,to:string)=>({id,from,to,polarity:"+" as const,material:false,delayed:false});
  const out=returns([e("a","left","right"),e("b","right","q"),e("c","q","left"),
    e("d","right","s"),e("e","s","left"),e("f","left","p"),e("g","p","p")],["a","b","f","g"]);
  expect(out.open).toEqual([2]);
  expect(out.cycles).toHaveLength(2);
  expect(out.cycles[0]).toMatchObject({inputs:[0,1],ties:[0],sign:"R"});
  expect(out.cycles[1].edges).toHaveLength(1);
  expect(()=>returns([],["missing"])).toThrow();
  const a=assemble(coolingYard()),q=starting(a);
  const loops=(rank:number)=>circuits(a,q,rank).cycles.map(v=>[v.sign,v.edges.length,v.inputs]);
  expect(loops(22)).toEqual([["B",6,[0,4]],["B",6,[1,5]],["B",6,[2,3]]]);
  expect(loops(20)).toEqual([["B",6,[0,4]],["R",12,[1,2,3,5]]]);
  const model=assemble(nested()),scope="a.box";
  expect(circuits(model,{...defaults(model,scope),sources:["sensor.out"]},0)).toEqual({cycles:[],open:[0]});
});

it("exports only finite numerals with the audited kernel for feasible and impossible assignments",async()=>{
  const a=assemble(coolingYard()),q=starting(a);
  const p=await certify(a,{...q,start:22,limit:1});
  const source=wiringProof(p,22);
  expect(source.startsWith(readFileSync("kernels/structure/Wiring.lean","utf8"))).toBe(true);
  expect(source).toContain("def locks : List Nat := [0,1,3,4]");
  expect(source).toContain("theorem unique");
  expect(source).not.toMatch(/north|east|load|sensor|sorry|axiom|native_decide/);
  expect(()=>wiringProof(p,14)).toThrow();
  const held=await certify(a,{...q,lock:[[0,3],[1,3]]});
  const no=wiringProof(held);
  expect(no).toContain("theorem impossible");
  expect(no).toContain("def affected : List Row := [0,1]");
  expect(no).toContain("def neighborhood : List Source := [3]");
  const altered=structuredClone(p);
  altered.candidates[0].assignment[0]=6;
  expect(()=>wiringProof(altered,22)).toThrow();
});

it("reports the limiting load, independently scores both grids and partitions ranks",()=>{
  const a=assemble(coolingYard()),q=starting(a);
  const all=compute(a,q);
  expect(all.original?.status).toBe("miss");
  expect(all.summary).toMatchObject({total:36,passes:1,best:22,complete:true});
  expect(all.candidates[0]).toMatchObject({rank:22,assignment:[4,5,3,2,0,1],tested:32,worst:2});
  expect(all.candidates[0].objective).toBeCloseTo(9.59469,5);
  const alt=all.candidates.find(c=>c.rank===14)!;
  expect(alt.runs[0].normal.pass).toBe(true);
  expect(alt.runs[2].fine.pass).toBe(false);
  expect(alt.runs[2].fine.value).toBeCloseTo(15.82,2);
  const explanation=explain(all,22);
  expect(explanation).toMatchObject({fix:{pick:[0,1,3,4],count:9,required:[]},observed:35,
    evidence:{pick:[2],count:1,required:[2]},nearest:{rank:20,changes:[3,5]}});
  const lock=explanation.fix.pick.map(i=>[i,all.candidates[0].assignment[i]]);
  expect(prepare(a,{...q,lock}).matches.total).toBe(1);
  expect(explain(all,14).nearest).toEqual({rank:22,changes:[1,2,3,5]});
  const rows=planStudy(a,{...q,start:14,limit:3});
  expect(rows.ranks).toEqual([14,15,16]);
  expect(rows.summary).toMatchObject({next:17,complete:false});
  expect(planStudy(a,{...q,limit:3}).ranks).toEqual([0,17,35]);
  expect(planStudy(a,{...q,start:35}).summary).toMatchObject({next:null,complete:false});
},30000);

it("refuses drafts when no measurable checks ran",async()=>{
  const b=nested();
  b.definitions[4].measures=[];
  const a=assemble(b),request={...defaults(a,"a.box"),sources:["sensor.out"]};
  const proof=await certify(a,request);
  expect(proof.summary).toMatchObject({passes:0,unchecked:1,best:null});
  expect(()=>draft(a,proof,0)).toThrow(/passing/);
});

it("reproduces a reviewed file and checks the source, report, rank and draft independently",async()=>{
  const a=assemble(coolingYard());
  const request={...starting(a),start:22,limit:1};
  const p=await certify(a,request);
  const text=exportStudy(a,p),v={request,expected:p.expected,rank:22};
  expect((await reopen(text)).proof).toEqual(p);
  const f=JSON.parse(text);
  f.proof.candidates[0].objective=0;
  await expect(reopen(JSON.stringify(f))).rejects.toThrow(/replay/);
  const {book,checked}=await preview(a,v);
  expect(book.definitions[0].links).toHaveLength(6);
  expect(await save(a,{...v,checked})).toEqual(book);
  await expect(save(a,{...v,checked:p.source})).rejects.toThrow(/candidate/);
  await expect(preview(a,{...v,rank:21})).rejects.toThrow(/passing/);
  await expect(preview(a,{...v,request:{...request,limit:2}})).rejects.toThrow(/changed/);
  const other=coolingYard();
  other.definitions[0].name="Revision";
  await expect(preview(assemble(other),v)).rejects.toThrow(/changed/);
  const page=await inspect(a,{...v,show:"links"},2,3);
  expect(page).toMatchObject({next:5,items:[["one.power","west.cool"],["west.rise","one.sensor"],["north.rise","two.sensor"]]});
  await expect(inspect(a,{request,show:"rows"})).rejects.toThrow(/expected/);
},30000);
