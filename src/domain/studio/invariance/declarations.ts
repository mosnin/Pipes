import type {Assembly} from "../assemble";
import {fail,join,type Operating} from "../format";
import type {Limits,Range} from "./model";

export type Declaration={owner:string;definition:string;source:string;path:string;set:keyof Operating;lo:number;hi:number;connected:boolean};
export function declared(a:Assembly){
  return [...a.scopes.values()].some(s=>!!s.definition.operating);
}
// Contracts use definition-local names. Resolve after mounting and sharing.
// A driven input is an obligation for its enclosing system, never a free
// disturbance with which to restrict the parent's space of allowed states.
export function inherited(a:Assembly){
  const {spec,declarations,tunes}=collectLimits(a);
  if(tunes.length>1)fail("Choose one independent setting for the full system or open Joint controls to coordinate multiple settings.");
  if(tunes.length)spec.tune=tunes[0];
  return {spec,declarations};
}
export function collectLimits(a:Assembly){
  const tunes:Range[]=[];
  const declarations:Declaration[]=[];
  const spec:Limits={stocks:[],inputs:[],outputs:[],settings:{}};
  const byId=new Map<string,Range>();
  for(const scope of a.scopes.values()){
    const rules=scope.definition.operating;
    if(!rules)continue;
    for(const role of ["stocks","inputs","outputs","tune"] as const){
      const items=role==="tune"?(rules.tune?[rules.tune]:[]):rules[role]??[];
      const seen=new Set<string>();
      for(const item of items){
        if(declarations.length>=1024)fail("Reduce the number of mounted operating limits to 1,024.");
        const source=join(scope.path,item.path);
        if(seen.has(source))fail("Remove the duplicate limit for "+source+".");
        seen.add(source);
        const part=a.variables.get(source)?.part;
        if(!part)fail("A limit of "+scope.definition.name+" refers to a missing quantity at "+source+".");
        if(role==="stocks"&&part.kind!=="stock")fail("Choose a stock at "+source+".");
        if((role==="inputs"||role==="tune")&&part.kind!=="constant")fail("Choose a constant input or setting at "+source+".");
        const target=a.sharing?.members.get(source)?.owner??source;
        const connected=role==="inputs"&&!a.controls.has(target);
        const key=connected?"outputs":role;
        const {lo,hi}=item;
        const range={path:target,lo,hi};
        declarations.push({owner:scope.path,definition:scope.definition.id,source,path:target,set:key,lo,hi,connected});
        const prev=byId.get(target);
        if(key==="tune"){
          if(prev)fail("Choose one independent setting for the full system. Declare shared settings at their common source.");
          tunes.push(range);
        }else if(prev){
          if(!spec[key].includes(prev)||key==="inputs")
            fail("Use one independent role or input range for "+target+".");
          prev.lo=Math.max(prev.lo,lo);prev.hi=Math.min(prev.hi,hi);
          if(prev.lo>=prev.hi)fail("Operating limits for "+target+" have no common interior.");
          continue;
        }else spec[key].push(range);
        byId.set(target,range);
      }
    }
  }
  return {spec,declarations,tunes};
}
