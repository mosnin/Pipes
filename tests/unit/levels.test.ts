// @vitest-environment node
import {writeFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {assemble,type Assembly} from "@/domain/studio/assemble";
import {EXAMPLES,example} from "@/domain/studio/examples";
import {book,component,constant,read,mount,measure} from "@/domain/studio/examples/helpers";
import {within,parentOf} from "@/domain/studio/format";
import {layerDiagram} from "@/domain/studio/exchange";
import {project} from "@/domain/studio/projection";
import {allocate,profile,indexLevels,resolveLevels,maximum,minimum} from "@/domain/studio/levels/choose";
import {exportLevels,inspectLevels,restoreLevels} from "@/domain/studio/levels/report";

const drive=assemble(example("drive"));
const focus="cooling.pack.coil.temperature";
const index=indexLevels(drive,drive.root);
function repeated(depth=8){
  return assemble(book(2,1,"s",...Array.from({length:depth+1},(_,i)=>component("cell"+i,
    "Rack "+i,"A pair of repeatable test cells.",[
      constant("demand","Load",1),read("power","Draw","demand * 3"),
      ...(i===depth?[]:[mount("left","A","cell"+(i+1)),mount("right","B","cell"+(i+1))])
    ],[],[],i%3?[measure("Peak","power","end",{max:2})]:[]))));
}

function score(row:{checks:number;links:number;opened:Set<string>},priority:string){
  const {checks,links,opened}=row;
  return priority==="links"?[links,checks,opened.size]:[checks,links,opened.size];
}

describe("selective map expansion",()=>{
  it("preserves a deep pin with every ancestor, resolves cost, and separates two uses of the same definition",()=>{
    const chosen=resolveLevels(index,{budget:24,pin:[focus]});
    expect(chosen.minimumCost).toBe(22);
    expect([...chosen.opened]).toEqual(["","cooling","cooling.pack","cooling.pack.coil"]);
    expect(chosen.layer.visible.get(focus)).toBe(focus);
    expect(chosen.layer.visible.get("cooling.pack.shell.temperature")).toBe("cooling.pack.shell");
    expect(chosen.totals).toMatchObject({points:22,checks:3,shown:27,internal:53,boundary:0,elsewhere:0});
    expect(resolveLevels(index,{budget:24,priority:"manual"}).layer.marks).toEqual(project(drive,drive.root,1).marks);
    const single=resolveLevels(index,{priority:"manual",pin:["shaft.rpm"]});
    expect([...single.opened]).toEqual(["","shaft"]);
    const s=drive.scopes.get("cooling")!;
    const nested=resolveLevels(indexLevels(drive,s),{pin:[focus],fold:["cooling.pack.shell"]});
    expect(nested.totals.boundary).toBeGreaterThan(0);
    expect(nested.totals.elsewhere).toBeGreaterThan(0);
    expect(nested.layer.visible.get(focus)).toBe(focus);
  });

  it("rejects conflicting, phantom, unrelated, duplicate and oversized requests",()=>{
    for(const req of [{pin:[focus],fold:["cooling.pack"]},{pin:["fake"]},{pin:[focus,focus]},
      {fold:["control","control"]},{budget:5},{budget:321},{budget:21,pin:[focus]},
      {pin:[""]},{fold:[focus]},{pin:["constructor"]},{budget:6.2},{extra:true}])
      expect(()=>allocate(index,req)).toThrow();
    expect(()=>allocate(indexLevels(drive,drive.scopes.get("shaft")!),{pin:[focus]})).toThrow();
  });

  it("matches all possible subsets of the drivetrain for every point limit and both objectives",()=>{
    const branches=[...drive.scopes.values()].slice(1);
    const feasible=[];
    for(let i=0;i<2**branches.length;i++){
      const group=branches.filter((_,j)=>i & (1<<j));
      const opened=new Set(["",...group.map(s=>s.path)]);
      if(!group.every(s=>opened.has(parentOf(s.path))))continue;
      const used=drive.root.definition.parts.length+group.reduce((n,s)=>n+s.definition.parts.length-1,0);
      const links=drive.wires.filter(w=>opened.has(w.scope)).length;
      const checks=drive.goals.filter(m=>opened.has(parentOf(m.variable))).length;
      feasible.push({opened,used,checks,links});
    }
    for(const priority of ["links","checks"]){
      for(const pin of [[],[focus],["control.regulator"]]){
        const stages=feasible.filter(v=>pin.every(path=>v.opened.has(drive.variables.get(path)?.owner??path)));
        for(let budget=Math.min(...stages.map(v=>v.used));budget<=69;budget++){
          const vectors=stages.filter(v=>v.used<=budget).map(v=>score(v,priority));
          vectors.sort((a,b)=>b[0]-a[0]||b[1]-a[1]||b[2]-a[2]);
          const result=allocate(index,{budget,pin,priority});
          expect(score(result,priority)).toEqual(vectors[0]);
          expect(result.used).toBeLessThanOrEqual(budget);
        }
      }
    }
  });

  it("reuses a single table across a requested range, including the last partial page",()=>{
    for(const priority of ["checks","links","manual"]){
      const request={priority,pin:[focus],fold:["control"]};
      const result=allocate(index,request);
      for(const offset of [0,40,120,294,499]){
        const range=profile(index,result,offset,40);
        expect(range.items.length).toEqual(Math.max(0,Math.min(range.total-offset,40)));
        for(const [budget,used,checks,links,opened] of range.items){
          const row=allocate(index,{...request,budget});
          expect([used,checks,links,opened]).toEqual([row.used,row.checks,row.links,row.opened.size-1]);
        }
      }
    }
  });

  it("accounts for every point, hidden connection, boundary crossing and shared owner across the example library",()=>{
    for(const sample of EXAMPLES){
      const a=assemble(example(sample.id));
      for(const s of a.scopes.values()){
        const table=indexLevels(a,s);
        for(const budget of [minimum(s),maximum(s)]){
          const result=resolveLevels(table,{budget});
          const {totals,layer}=result;
          const names=new Set(layer.marks.map(p=>p.path));
          expect(layer.clipped).toBe(0);
          expect(layer.marks.length).toBeLessThanOrEqual(budget);
          expect(layer.visible.size).toBe([...a.variables.keys()].filter(path=>within(path,s.path)).length);
          expect([...layer.visible].every(([path,alias])=>names.has(alias)&&within(path,alias))).toBe(true);
          expect(totals.shown+totals.internal+totals.boundary+totals.elsewhere).toBe(a.wires.length);
          expect([...result.hidden.values()].reduce((a,b)=>a+b,0)).toBe(totals.internal);
          expect(new Set(layer.traces.flatMap(row=>row.wires)).size).toBe(totals.shown);
          expect(totals.checks).toBe(a.goals.filter(g=>names.has(g.variable)).length);
          expect(layer.traces.every(r=>names.has(r.from)&&names.has(r.to))).toBe(true);
          if(s===a.root)expect(totals.boundary+totals.elsewhere).toBe(0);
        }
      }
    }
  },30000);

  it("reserves the final occurrence across 511 repeated systems under a 40-point cap",()=>{
    const a=repeated(),path=Array(8).fill("right").join(".")+".power";
    const studied=indexLevels(a,a.root);
    expect(a.scopes.size).toBe(511);
    const result=resolveLevels(studied,{pin:[path],priority:"checks",budget:40});
    expect(result.layer.visible.get(path)).toBe(path);
    expect(result.used).toBeLessThanOrEqual(40);
    expect(result.used).toBe(result.layer.marks.length);
    expect(()=>resolveLevels(studied,{pin:[...a.scopes.keys()].slice(1),budget:320})).toThrow(/points/);
    expect(allocate(studied,{budget:320}).used).toBe(320);
  });

  it("requires the exact same revision, boundary and reconstructable map, keeping labels out of Mermaid syntax",async()=>{
    const view=resolveLevels(index,{pin:[focus]});
    const file=await exportLevels(index,view);
    expect(file.external_action_authorized).toBe(false);
    const opened=await restoreLevels(index,JSON.stringify(file));
    expect(opened.totals).toEqual(view.totals);
    expect([...opened.opened]).toEqual([...view.opened]);
    for(const change of [{source:"fs_"+"a".repeat(64)},{links:[]},{points:[]},{external_action_authorized:true},{injected:"data"}])
      await expect(restoreLevels(index,JSON.stringify({...file,...change}))).rejects.toThrow();
    await expect(restoreLevels(indexLevels(drive,drive.scopes.get("cooling")!),JSON.stringify(file))).rejects.toThrow();
    const diagram=layerDiagram(drive,view.layer);
    expect(diagram.match(/subgraph g/g)).toHaveLength(view.opened.size);
    expect(diagram).not.toContain("undefined");
    const raw=example("drive");
    raw.definitions[0].parts[0].name='unsafe"]\nclick a "javascript:alert(1)"\n%%{init:<script>}%%';
    const untrusted=assemble(raw);
    const clean=layerDiagram(untrusted,resolveLevels(indexLevels(untrusted,untrusted.root),{priority:"manual"}).layer);
    expect(clean).not.toMatch(/\nclick|%%|<script>/);
  });

  it("pages the exact map, a filtered trace and one underlying wire without changing the assembly",async()=>{
    const settings={pin:[focus],budget:24};
    const summary=await inspectLevels(drive,"",{settings});
    expect(summary).toMatchObject({points:22,expanded:3,checks:3,external_action_authorized:false});
    const expected=summary.source;
    const call=(section:string,more={},start=0,n=2)=>inspectLevels(drive,"",{settings,section,expected,...more},start,n);
    expect(await call("points")).toMatchObject({total:22,next:2});
    expect(await call("branches")).toMatchObject({total:11,next:2});
    expect(await call("connections",{bundle:0})).toMatchObject({source:expected});
    expect(await call("links",{point:focus})).toMatchObject({source:expected});
    expect(await call("profile")).toMatchObject({items:[[22,22,3,27,3],[23,22,3,27,3]]});
    expect(await call("mermaid")).toMatchObject({diagram:layerDiagram(drive,resolveLevels(index,settings).layer)});
    await expect(call("summary",{expected:"fs_"+"1".repeat(64)})).rejects.toThrow(/changed/);
    await expect(call("connections",{bundle:87})).rejects.toThrow();
    await expect(call("links",{point:"shaft.rpm"})).rejects.toThrow();
    await expect(call("links",{bundle:2})).rejects.toThrow();
  });
});

if(process.env.FABRIC1_LEVELS_EVIDENCE==="1")it("emits independent integer optimization inputs",()=>{
  const rows:unknown[]=[];
  function capture(a:Assembly,id:string){
    const s=a.root,table=indexLevels(a,s);
    const scopes=[...a.scopes.values()].map(x=>({path:x.path,parts:x.definition.parts.length}));
    const wires=a.wires.filter(w=>!w.shared).map(w=>w.scope);
    const goals=a.goals.map(g=>g.variable);
    const jobs=[];
    const seeds=[...a.variables.keys()];
    for(const priority of ["checks","links"]){
      for(let i=0;i<8;i++){
        const pin=i%2&&seeds.length?[seeds[seeds.length-1]]:[];
        const probe=allocate(table,{priority,pin});
        const budget=Math.max(1,probe.minimumCost,Math.min(maximum(s),[6,22,24,32,45,60,91,320][i]));
        const result=allocate(table,{priority,budget,pin});
        jobs.push({pin,priority,budget,used:result.used,open:[...result.opened],links:result.links,checks:result.checks});
      }
    }
    rows.push({id,scopes,wires,goals,jobs,...(id==="drive"?{
      connections:a.wires.map(w=>[w.source,w.target,w.scope,w.kind,!!w.delay]),
      occurrences:[...a.scopes.values()].map(s=>({path:s.path,parts:s.definition.parts.map(p=>[p.id,p.name,p.kind])}))
    }:{})});
  }
  for(const item of EXAMPLES)capture(assemble(item.build()),item.id);
  capture(repeated(),"racks");
  writeFileSync("map-evidence.json",JSON.stringify(rows));
},30000);
