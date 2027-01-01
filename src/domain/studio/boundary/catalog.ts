import {parseUnit, sameUnit, type Unit} from "@/domain/dynamics/units";
import type {Assembly, Wire} from "../assemble";
import {fail, within} from "../format";

export type Place = {path:string;name:string;owner:string;kind:"stock"|"transit"|"outside"};
export type Channel = {
  path:string; name:string; owner:string; source:Place; target:Place;
  sent:string; received:string; transit?:Place; delay?:Wire["delay"];
};
export type Account = {
  anchor:string; unit:string; typed:boolean; stocks:Place[]; channels:Channel[];
};

/** A material flow has exactly one supplier and one receiver. Resolve every
 * public port before grouping repeated definitions by installed location.
 * Only declared, compatible quantities can be pooled across separate networks.
 * Missing units never allow two unrelated sets of stocks to be summed. */
export function accounts(a:Assembly):Account[]{
  const entering=new Map<string,Wire>(),leaving=new Map<string,Wire>();
  const reservoirs=new Map<string,Place>();
  const edges=new Map<string,Set<string>>();
  const outside=new Map<string,Place>();
  for(const {path,part,owner} of a.variables.values()){
    if(part.kind==="stock"){
      reservoirs.set(path,{path,name:part.name,owner,kind:"stock"});
      edges.set(path,new Set());
    }
    if(part.kind==="cloud")outside.set(path,{path,name:part.name,owner,kind:"outside"});
  }
  for(const wire of a.wires){
    if(wire.kind!=="material")continue;
    const refs=a.variables.get(wire.source)?.part.kind==="flow"?leaving:entering;
    const key=refs===leaving?wire.source:wire.target;
    if(refs.has(key))fail("Repeated material connection at "+key+".");
    refs.set(key,wire);
  }
  const channels:Channel[]=[];
  for(const {part,path,owner} of a.variables.values()){
    if(part.kind!=="flow")continue;
    const start=entering.get(path),end=leaving.get(path);
    if(!start||!end)fail("Connect both ends of "+path+" before checking a balance.");
    const source=reservoirs.get(start.source)??outside.get(start.source);
    const target=reservoirs.get(end.target)??outside.get(end.target);
    if(!source||!target||source.kind==="outside"&&target.kind==="outside")
      fail("Choose stocks or external boundaries for "+path+".");
    const leg:Channel={path,name:part.name,owner,source,target,sent:start.id,received:end.id};
    if(end.delay){
      // Material in transit belongs to the system declaring the flow.
      // Delayed information and control wires carry no inventory.
      leg.transit={path,name:part.name,owner,kind:"transit"};
      leg.delay=end.delay;
    }
    channels.push(leg);
    if(source.kind==="stock"&&target.kind==="stock"){
      edges.get(source.path)!.add(target.path);
      edges.get(target.path)!.add(source.path);
    }
  }
  const grouped:{identity:Unit|null; account:Account}[]=[];
  const index=new Map<string,Account>();
  const seen=new Set<string>();
  for(const p of reservoirs.values()){
    if(seen.has(p.path))continue;
    const stack=[p.path],list:Place[]=[];
    let label="",complete=true,identity:Unit|null=null;
    while(stack.length){
      const path=stack.pop()!;
      if(seen.has(path))continue;
      seen.add(path);
      const stock=reservoirs.get(path)!;
      list.push(stock);
      const part=a.variables.get(path)!.part;
      const name=part.kind==="stock"?part.unit:undefined;
      const unit=name&&parseUnit(name);
      if(!unit)complete=false;
      else{
        if(identity&&!sameUnit(identity,unit))fail("A material link joins unlike quantities at "+path+".");
        identity=unit;
        if(!label)label=name!;
      }
      for(const adjacent of edges.get(path)!)if(!seen.has(adjacent))stack.push(adjacent);
    }
    // Unitless counters are local unless a material connection joins them.
    const key=complete&&identity?.size?identity:null;
    let entry=key?grouped.find(g=>g.identity&&sameUnit(key,g.identity)):undefined;
    if(!entry){
      entry={identity:key,account:{anchor:p.path,unit:complete?label:"unspecified",
        typed:complete,stocks:[],channels:[]}};
      grouped.push(entry);
    }
    for(const place of list){
      index.set(place.path,entry.account);
      entry.account.stocks.push(place);
    }
  }
  for(const c of channels)(index.get(c.source.path)??index.get(c.target.path))!.channels.push(c);
  return grouped.map(g=>g.account);
}

export const inside = (place:Place,scope:string,also:readonly string[]=[]) =>
  place.kind!=="outside" && (within(place.owner,scope)||also.some(path=>within(place.owner,path)));
export const covers = (account:Account,scope:string,also:readonly string[]=[]) =>
  account.stocks.some(p=>inside(p,scope,also))||account.channels.some(c=>c.transit&&inside(c.transit,scope,also));

export function checkSelection(a:Assembly,scope:string,also:readonly string[]=[]){
  if(also.length>31)fail("Select up to 32 disjoint systems at a time.");
  const roots=[scope,...also];
  for(const [i,path] of roots.entries()){
    if(!a.scopes.has(path))fail("Select an installed system boundary.");
    if(roots.some((part,j)=>j!==i&&within(path,part)))fail("Select disjoint systems. A parent already includes its children.");
  }
  return roots;
}

export function choose(a:Assembly,scope:string,anchor?:string,also:readonly string[]=[],sets=accounts(a)){
  checkSelection(a,scope,also);
  const options=sets.filter(set=>covers(set,scope,also));
  const path=anchor&&(a.sharing?.members.get(anchor)?.owner??anchor);
  const selected=path?options.find(set=>set.stocks.some(s=>s.path===path)):options[0];
  if(!selected)fail("Choose a stock in a quantity that crosses or occupies this system.");
  return selected;
}
