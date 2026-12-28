import type { Assembly, Scope } from "../assemble";
import { fail, join } from "../format";
import { handles } from "./model";
import { storageTree } from "./partition";

export function stockInfo(a:Assembly,s:Scope,target?:string){
  if(target){
    const owner=a.sharing?.members.get(target)?.owner??target;
    const list=a.sharing?.byOwner.get(owner);
    if(!list)fail("Choose an owner or a member of a shared stock.");
    return {owner,totalDesigns:String(storageTree(a,owner).count),
      rows:list.map(m=>({path:m.path,via:m.via,inlet:m.inlet,outlet:m.outlet,fallback:m.fallback}))};
  }
  const stocks=s.definition.parts.flatMap(p=>{
    if(p.kind!=="stock")return [];
    const path=join(s.path,p.id),m=a.sharing?.members.get(path);
    const n=s.definition.sharedStocks?.find(g=>g.stock===p.id)?.members.length;
    return [{stock:p.id,unit:p.unit,nonNegative:!!p.nonNegative,
      ...(m?{owner:m.owner,via:m.via,fallback:p.initial}:{opening:p.initial}),
      ...(n?{joined:n}:{}),...(a.sharing?.byOwner.has(path)?{designs:String(storageTree(a,path).count)}:{})}];
  });
  return {path:s.path,stocks:stocks.length,rows:[...stocks,...handles(a,s).map(h=>{
    const b=a.sharing?.members.get(h.path);
    return {path:h.path,inlet:h.inlet,outlet:h.outlet,unit:h.unit,nonNegative:h.nonNegative,
      fallback:h.fallback,via:b?.via,owner:b?.owner};
  })]};
}
