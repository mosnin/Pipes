import {expect,it,describe} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {EXAMPLES,example,blank,balance} from "@/domain/studio/examples";
import {book,component,constant,mount,read} from "@/domain/studio/examples/helpers";
import {within,parentOf} from "@/domain/studio/format";
import {impact} from "@/domain/studio/impact";
import {ancestry,crossings,indexStructure,partition,tipCount,findItems} from "@/domain/studio/structure/tree";
import {arrange,connector,sector} from "@/domain/studio/structure/arrange";
import {exportStructure,inspectStructure,restoreStructure} from "@/domain/studio/structure/report";

const source=example("drive"),a=assemble(source);
const focus="cooling.pack.coil.temperature";
const index=indexStructure(a);
const view=partition(index,"",{focus,depth:1});

describe("system structure",()=>{
  it("locates a selected occurrence without closing other branches or shifting its leaf interval",()=>{
    const v=partition(index,"",{depth:1});
    expect(v.ends.map(n=>n.path)).toEqual(["profile","control","power","cooling","shaft","motor"]);
    expect([v.drawn,v.folded,view.drawn,view.folded,view.ends.length]).toEqual([8,72,27,53,22]);
    expect(view.focus).toMatchObject({incoming:3,outgoing:2,inside:0,definition:"body",lo:33,hi:34});
    expect(ancestry(index,v.root,view.focus).map(n=>n.path)).toEqual(["","cooling","cooling.pack","cooling.pack.coil",focus]);
    expect(findItems(index,v.root,"BODY.TEMPERATURE").map(n=>n.path)).toEqual([focus,"cooling.pack.shell.temperature"]);
    for(const n of v.ends.filter(g=>g.path!=="cooling"))expect(view.ends.includes(n)).toBe(true);
    const scope=partition(index,"cooling",{depth:1});
    expect(scope.root).toMatchObject({incoming:1,outgoing:1,inside:26,variables:24,systems:4});
    expect(scope.drawn+scope.folded).toBe(26);
  });

  it("checks every installed boundary against a direct address scan for every example",()=>{
    for(const sample of EXAMPLES){
      const model=assemble(sample.build());
      for(const mode of ["wiring","influence"] as const){
        const x=indexStructure(model,mode);
        const roots=x.items.filter(n=>n.kind==="system");
        expect(roots.length).toBe(model.scopes.size);
        expect(x.items.length).toBe(model.scopes.size+model.variables.size);
        expect(x.edges.length+x.omitted).toBe(model.wires.length);
        for(const n of x.items){
          const branch=x.items.filter(p=>within(p.path,n.path));
          const tips=x.tips.filter(p=>within(p.path,n.path));
          expect(x.items.slice(n.id,n.end).map(v=>v.id)).toEqual(branch.map(v=>v.id));
          expect(x.tips.slice(n.lo,n.hi).map(v=>v.id)).toEqual(tips.map(v=>v.id));
          expect(tipCount(n)).toBe(tips.length);
          expect(n.variables+n.systems).toBe(branch.length);
          expect(n.checks).toBe(model.goals.filter(g=>(g.min!==undefined||g.max!==undefined)&&within(g.variable,n.path)).length);
          expect(n.aliases).toBe(branch.filter(p=>model.sharing?.members.has(p.path)).length);
          const lists=crossings(x,n);
          let internal=0,incoming=0,outgoing=0;
          for(const {wire} of x.edges){
            const from=within(wire.source,n.path),to=within(wire.target,n.path);
            if(from&&to)internal++;else if(from)outgoing++;else if(to)incoming++;
          }
          expect([n.inside,n.incoming,n.outgoing]).toEqual([internal,incoming,outgoing]);
          expect([lists.inside.length,lists.incoming.length,lists.outgoing.length]).toEqual([internal,incoming,outgoing]);
        }
        for(const root of roots){
          for(const depth of new Set([1,2,Math.max(1,root.height)])){
            const v=partition(x,root.path,{depth});
            expect(v.ends.flatMap(n=>x.tips.slice(n.lo,n.hi).map(t=>t.path))).toEqual(x.tips.slice(root.lo,root.hi).map(t=>t.path));
            const lookup=(path:string)=>v.ends.find(n=>within(path,n.path));
            const result=v.groups.flatMap(g=>g.edges.map(e=>[e.rank,g.from,g.to]));
            const expected=x.edges.flatMap(e=>{
              const left=lookup(e.wire.source),right=lookup(e.wire.target);
              return left&&right&&left!==right?[[e.rank,left.id,right.id]]:[];
            });
            expect(result.sort((u,v)=>u[0]-v[0])).toEqual(expected);
          }
        }
      }
    }
  },65000);

  it("orients withdrawals consistently with impact and excludes the environment in influence mode",()=>{
    const x=indexStructure(a,"influence");
    expect(x.omitted).toBe(5);
    const tank=assemble(balance("Tank","kg","s"));
    const model=indexStructure(tank,"influence");
    const withdrawals=model.edges.filter(e=>tank.wires[e.rank].source!==e.wire.source);
    expect(withdrawals.length).toBeGreaterThan(0);
    for(const e of withdrawals){
      expect(e.wire.source).toBe(tank.wires[e.rank].target);
      expect(e.wire.polarity).toBe("-");
      expect(impact(tank,e.wire.source).route(e.wire.target)).toHaveLength(1);
    }
  });

  it("positions the same intervals and connection endpoints in the two layouts",()=>{
    const both=partition(index,"",{depth:4});
    for(const shape of ["layers","rings"] as const)for(const width of [294,463,890]){
      const d=arrange(both,width,360,shape);
      for(const p of d.places.values()){
        const {box:b,arc:r}=p;
        expect(r.end).toBeGreaterThan(r.start);
        expect(r.outer).toBeGreaterThan(r.inner);
        expect((r.end-r.start)/(2*Math.PI)).toBeCloseTo(b.w/(d.origin*tipCount(both.root)),10);
        expect(sector(r)).not.toMatch(/NaN|Infinity/);
        if(p.depth>1){
          const parent=d.places.get(index.items[p.id].parent)!;
          expect(parent.box.x).toBeLessThanOrEqual(b.x);
          expect(parent.box.x+parent.box.w+1e-8).toBeGreaterThanOrEqual(b.x+b.w);
          expect(parent.arc.inner).toBeCloseTo(r.outer,8);
        }
      }
      for(const g of both.groups)expect(connector(both,d,g.from,g.to)).not.toMatch(/NaN|Infinity/);
    }
  });

  it("handles empty and repeated systems without assuming each leaf is a variable",()=>{
    const v=partition(indexStructure(assemble(blank("Unbuilt"))),"");
    expect(v.ends).toEqual([v.root]);
    expect(v.root).toMatchObject({height:0,variables:0,lo:0,hi:1});
    const deep=assemble(book(2,1,"s",...Array.from({length:9},(_,i)=>component("cell"+i,"Cell "+i,"Repeated frame",
      [constant("load","Load",1),read("draw","Draw","load * 3"),
        ...(i===8?[]:[mount("a","A","cell"+(i+1)),mount("b","B","cell"+(i+1))])],[]))));
    const x=indexStructure(deep);
    expect(x.items).toHaveLength(1533);
    expect(x.tips).toHaveLength(1022);
    const n=x.tips.at(-1)!;
    const expanded=partition(x,"",{depth:1,focus:n.path});
    expect(expanded.focus).toBe(n);
    expect(x.families.get(n.key)).toHaveLength(256);
    expect(expanded.levels).toBe(9);
    expect(expanded.drawn+expanded.folded).toBe(511);
  });

  it("rebuilds the complete view from one pinned revision and rejects stale or edited evidence",async()=>{
    const file=await exportStructure(view);
    const read=(value:unknown)=>restoreStructure(a,JSON.stringify(value));
    expect((await read(file)).focus.path).toBe(focus);
    expect(file.external_action_authorized).toBe(false);
    expect(JSON.stringify(file)).not.toMatch(/Winding|equation|initial|series/);
    await expect(read({...file,source:"fs_"+"0".repeat(64)})).rejects.toThrow("revision");
    await expect(read({...file,items:file.items.slice(1)})).rejects.toThrow("match");
    await expect(read({...file,links:[]})).rejects.toThrow("match");
    await expect(read({...file,external_action_authorized:true})).rejects.toThrow("match");
    await expect(read({...file,settings:{...file.settings,depth:0}})).rejects.toThrow("settings");
    await expect(restoreStructure(a," ".repeat(3*1024**2+1))).rejects.toThrow("3 MiB");
  });

  it("pages only selected occurrences and wires, preserving one revision",async()=>{
    const q=async(options:object={},offset=0,limit=12)=>JSON.parse(JSON.stringify(
      await inspectStructure(a,"",{depth:1,focus,...options},offset,limit)));
    const {source:expected}=await q();
    const branch=await q({expected,section:"occurrences"},0,1);
    expect(branch).toMatchObject({total:2,next:1,items:[{id:view.focus.id,path:focus}]});
    expect((await q({expected,section:"occurrences"},1,1)).items[0].parent).toEqual("cooling.pack.shell");
    const link=(await q({expected,section:"links"})).items[0];
    const records=await q({expected,section:"wires",link:link.id});
    expect(records.total).toBe(link.count);
    expect((await q({expected,section:"ancestors"})).items.at(-1).parent).toBe(parentOf(focus));
    expect((await q({expected,section:"incoming"})).total).toBe(3);
    await expect(q({expected:"fs_"+"5".repeat(64)})).rejects.toThrow("changed");
    await expect(q({section:"links",link:0})).rejects.toThrow("link");
    await expect(q({section:"wires",link:3000})).rejects.toThrow("link");
    await expect(q({direction:"physics"})).rejects.toThrow("structure");
    await expect(q({scope:""})).rejects.toThrow("structure");
    expect(()=>partition(index,"cooling",{focus:"shaft"})).toThrow("inside");
    expect(()=>partition(index,focus,{})).toThrow("system");
  });
});
