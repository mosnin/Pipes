import type {Assembly} from "../assemble";
import {buildCompiler} from "../architecture/model";
import {capacity} from "../capacity";
import {fail,join,MAX_QUANTITY} from "../format";
import {placementSpace} from "../architecture/space";
import {combine,readPolicy,safe,type Merge,type Rule,type Policy} from "./policy";

type Option={name:string;option:string;values:number[];cost:number;rank:bigint};
export type Branch={
  name:string;path:string;children:Branch[];slot?:number;choices:Option[];
  active:number[];send:number[];ops:Merge[];rules:(Rule|undefined)[];
  own:number[];fixed:number[];
};
export type Tree={policy:Policy;root:Branch;space:ReturnType<typeof placementSpace>;axis:number;nodes:number};

/** Collapse fixed subtrees once. Except for the positions on the search
 * tree, all charges and all exclusivity rules stay with the source. */
function resources(a:Assembly) {
  return new Map(capacity(a).map(p=>[p.id,{unit:p.unit,shares:new Map(p.shares.map(row=>[row.path,row]))}]));
}
function lookup(p:Policy){
  return p.fields.map(f=>{
    const table=new Map<string,number>();
    if("table" in f.source)for(const row of f.source.table){
      const key=(row.path??"")+"|"+row.option;
      if(table.has(key))fail("Duplicate table entry for "+f.id+".");
      table.set(key,row.value);
    }
    return table;
  });
}

/** Only the declared integer summaries cross a subsystem boundary. Every
 * selected position contributes once. The placement index stays in the
 * library's original order even when the tree groups interleaved slots. */
export function compileTree(a:Assembly,input:unknown):Tree {
  const policy=readPolicy(input);
  const family=a.book.family??fail("Add a component library with replacement positions first.");
  const space=placementSpace(family);
  const factors=space.prices.map(()=>1n);
  for(let i=factors.length-2;i>=0;i--)factors[i]=factors[i+1]*BigInt(space.prices[i+1].length);
  const {fields}=policy;
  const needPools=fields.some(f=>"reservation" in f.source);
  const bindings=(source:Assembly)=>{
    const pools:ReturnType<typeof resources>=needPools?resources(source):new Map();
    for(const field of fields){
      if(!("reservation" in field.source))continue;
      const pool=pools.get(field.source.reservation);
      if(!pool||pool.unit!==field.unit)fail("Use a declared resource in "+field.unit+".");
      for(const row of pool.shares.values())if(!row.declared)
        fail("Declare "+field.source.reservation+" at "+(row.path||"the root")+", including zero reservations.");
    }
    return {source,pools};
  };
  const host=bindings(a);
  // A mounted definition can inherit constants from several ancestors.
  // Resolve one changed position against the actual host so neither bare
  // variant defaults nor an unconnected input can masquerade as capacity.
  const compile=buildCompiler(a);
  const installed=family.slots.map(()=>0);
  const tables=lookup(policy);
  const used=tables.map(()=>new Set<string>());
  const slots=new Map(family.slots.map((s,i)=>[s.path,i]));
  const paths=new Set([""]);
  for(const path of slots.keys()){
    let prefix="";
    for(const id of path.split(".")){
      prefix=join(prefix,id);
      paths.add(prefix);
    }
  }
  const axis=fields.findIndex(f=>f.id===policy.axis?.field);
  const rules=new Map<string,Rule>();
  for(const r of policy.rules){
    if(!paths.has(r.path))fail("Declare a position under "+r.path+" before setting a bound.");
    if(slots.has(r.path)&&r.combine)fail("Combine children only at an ancestor of "+r.path+".");
    rules.set(r.path+"|"+r.field,r);
  }
  function values(path:string,option:string,cost:number,{source,pools}:typeof host){
    const at=path;
    return fields.map((f,i)=>{
      const s=f.source;
      if("price" in s)return cost;
      if("table" in s){
        const exact=path+"|"+option;
        const key=tables[i].has(exact)?exact:"|"+option;
        used[i].add(key);
        return tables[i].get(key)??fail("Declare "+f.id+" for "+(option||"the original")+" at "+path+".");
      }
      if("reservation" in s){
        const pool=pools.get(s.reservation);
        const row=pool?.shares.get(at);
        const parent=host.pools.get(s.reservation);
        if(!row?.declared||pool?.unit!==f.unit||parent?.unit!==f.unit)fail("Declare "+s.reservation+" in "+f.unit+" at "+(option||path)+".");
        return safe(row.peak);
      }
      const key=join(at,s.constant);
      const part=source.variables.get(key)?.part,n=source.controls.get(key);
      if(part?.kind!=="constant"||(part.unit||"1")!==f.unit||n===undefined||!Number.isInteger(n)||n<0||n>MAX_QUANTITY)
        fail("Use an adjustable nonnegative whole "+s.constant+" in "+f.unit+" at "+(option||path)+".");
      return n;
    });
  }
  function visit(path:string,send:number[]):Branch {
    const scope=a.scopes.get(path)??fail("Missing group "+path+".");
    const local=fields.map(f=>rules.get(path+"|"+f.id));
    const active=fields.flatMap((_,i)=>send.includes(i)||local[i]?[i]:[]);
    const ops=fields.map((f,i)=>local[i]?.combine??f.combine);
    const own=fields.map(()=>0),fixed=fields.map(()=>0);
    const slot=slots.get(path);
    const children:Branch[]=[],choices:Option[]=[];
    const branch={name:scope.name,path,children,slot,choices,active,send,ops,rules:local,own,fixed};
    if(slot!==undefined){
      const options=["",...family.slots[slot].options];
      for(const [i,option] of options.entries()){
        const cost=space.prices[slot][i];
        const current=option?bindings(compile(installed.map((n,j)=>slot===j?i:n))):host;
        const name=current.source.scopes.get(path)!.definition.name;
        choices.push({name,option,cost,rank:BigInt(i)*factors[slot],values:values(path,option,cost,current)});
      }
      return branch;
    }
    for(const child of scope.children.values())if(paths.has(child.path))children.push(visit(child.path,active));
    if(!children.length)fail("Select at least one position inside "+scope.name+".");
    for(const [i,{source}] of fields.entries())if("reservation" in source){
      const pool=host.pools.get(source.reservation)??fail("Choose a declared resource.");
      const row=pool.shares.get(path)!;
      ops[i]=row.mode==="exclusive"?"max":"sum";
      own[i]=row.own;
      for(const c of scope.children.values())if(!paths.has(c.path))
        fixed[i]=safe(combine(fixed[i],pool.shares.get(c.path)!.peak,ops[i]));
    }
    return branch;
  }
  const root=visit("",axis===-1?[]:[axis]);
  for(const [i,table] of tables.entries())if(table.size!==used[i].size)fail("Remove unused table entries for "+fields[i].id+".");
  return {root,policy,space,axis,nodes:paths.size};
}
