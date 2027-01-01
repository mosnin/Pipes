import {assemble,type Assembly} from "../assemble";
import {sameContent} from "../composition";
import {fail,ModelError} from "../format";
import {combinedOrder,preferredOrder,type Orders} from "./order";

export const SIDES=["base","left","right"] as const;
export type Side=typeof SIDES[number];
export type Picks=Partial<Record<string,Side>>;
type Action="left"|"right"|"same"|"combine"|"conflict";
type Detail="field"|"add"|"delete"|"delete/edit"|"add/add"|"identity"|"list"|"order";
type Values=[unknown,unknown,unknown];
export type EditRow={
  id:string; path:string[]; detail:Detail; action:Action;
  /** Absence is distinct from an empty value. Wire views omit absent fields. */
  values:Values; choice?:Side; value:unknown; unresolved:boolean;
};
export type ChangeSet={
  rows:EditRow[]; pending:number;
  candidate?:Assembly; error?:string;
};
const isObject=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const identityCollections=new Set(["definitions","parts","ports","pools","scenarios","states","rules","sync","events","gates","contracts","modes","annotations","variants"]);
const sealed=new Set(["binding","delay","position","time","table","model"]);

// Lists with no stable key (ordered instructions, timing rows, numeric
// tables) are indivisible. Duplicates also force an indivisible edit.
// Keys for links follow the same uniqueness test as assemble.connections.
function identity(list:string,item:unknown){
  if(!isObject(item))return;
  if(identityCollections.has(list)&&typeof item.id==="string")return item.id;
  if(list==="links"&&typeof item.from==="string"&&typeof item.to==="string")
    return (item.kind==="material"?"material":"signal")+" "+item.from+" → "+item.to;
  if(list==="sharedStocks"&&typeof item.stock==="string")return item.stock;
  if(list==="measures"&&typeof item.name==="string")return item.name;
  if(list==="reservations"&&typeof item.pool==="string")return item.pool;
  if(["slots","stocks","inputs","outputs","controls"].includes(list)&&typeof item.path==="string")return item.path;
}
function index(list:string,values:unknown[]){
  const m=new Map<string,unknown>();
  for(const value of values){
    const key=identity(list,value);
    if(!key||m.has(key))return;
    m.set(key,value);
  }
  return m;
}

function action([o,l,r]:Values):Action{
  if(sameContent(l,r))return "same";
  if(sameContent(o,l))return "right";
  if(sameContent(o,r))return "left";
  return "conflict";
}

function detail([o,l,r]:Values):Detail{
  if(o===undefined)return l!==undefined&&r!==undefined&&!sameContent(l,r)?"add/add":"add";
  if(l===undefined||r===undefined)return action([o,l,r])==="conflict"?"delete/edit":"delete";
  if(Array.isArray(o))return "list";
  return isObject(o)?"identity":"field";
}
const ordered=(xs:string[],ys:string[])=>xs.length===ys.length&&xs.every((k,i)=>k===ys[i]);

export function reconcile(base:Assembly,left:Assembly,right:Assembly,picks:Picks={},projection?:"left"|"right"):ChangeSet{
  const rows:EditRow[]=[];
  let pending=0,seen=0;
  const field=(path:string[],values:Values,kind=detail(values),order?:string[])=>{
    const id="c"+(rows.length+1);
    const picked=Object.hasOwn(picks,id);
    const choice=picked?picks[id]:projection;
    if(choice!==undefined){
      if(!SIDES.includes(choice))fail("Choose base, left or right for "+id+".");
      if(picked)seen++;
    }
    let result=action(values);
    if(kind==="order"&&result==="conflict"&&order)result="combine";
    const unresolved=result==="conflict"&&!choice;
    if(unresolved)pending++;
    const value=choice?values[SIDES.indexOf(choice)]:
      result==="combine"?order:result==="right"?values[2]:result==="conflict"?values[0]:values[1];
    rows.push({id,path,detail:kind,action:result,values,...(choice?{choice}:{}),value,unresolved});
    return value;
  };
  function visit(path:string[],v:Values,item=false):unknown{
    const [o,l,r]=v;
    if(sameContent(o,l)&&sameContent(o,r))return o;
    const name=path.at(-1)??"";
    if(Array.isArray(o)&&Array.isArray(l)&&Array.isArray(r)){
      const a=index(name,o),b=index(name,l),c=index(name,r);
      if(a&&b&&c){
        const orders:Orders=[[...a.keys()],[...b.keys()],[...c.keys()]];
        const keys=Array.from(new Set(orders.flat())).sort();
        const updated=new Map<string,unknown>();
        for(const k of keys){
          const entry=visit([...path,k],[a.get(k),b.get(k),c.get(k)],true);
          if(entry!==undefined)updated.set(k,entry);
        }
        let order=orders[0];
        if(!ordered(order,orders[1])||!ordered(order,orders[2])){
          const union=!projection&&action(orders)==="conflict"?combinedOrder(orders):undefined;
          const selected=field([...path,"@order"],orders,"order",union) as string[];
          order=preferredOrder(selected,keys).filter(k=>updated.has(k));
          // Show the order actually installed, including retained additions.
          rows.at(-1)!.value=order;
        }
        return order.filter(k=>updated.has(k)).map(k=>updated.get(k));
      }
    }
    if(isObject(l)&&isObject(r)&&(isObject(o)||(o===undefined&&name==="settings"&&!item))&&(!sealed.has(name)||item)){
      const start=o??{};
      // A variant of a different kind, or an installation of a different
      // definition, must be chosen as a whole. Never transplant overrides.
      if(item&&["kind","ref","op"].some(k=>start[k]!==l[k]||start[k]!==r[k]))return field(path,v);
      const keys=Array.from(new Set([start,l,r].flatMap(x=>Object.keys(x)))).sort();
      const out:[string,unknown][]=[];
      for(const k of keys){
        const value=visit([...path,k],[start[k],l[k],r[k]]);
        if(value!==undefined)out.push([k,value]);
      }
      return !out.length&&o===undefined?undefined:Object.fromEntries(out);
    }
    return field(path,v);
  }
  const merged=visit([],[base.book,left.book,right.book]);
  if(seen!==Object.keys(picks).length)fail("The choices do not belong to this review.");
  if(pending)return {rows,pending};
  // A textually compatible combination can still break a binding, close
  // an algebraic loop or exceed a structural budget. Never return a book
  // before the same full validation as a newly loaded system.
  try{return {rows,pending,candidate:assemble(merged)};}
  catch(error){
    if(!(error instanceof ModelError))throw error;
    return {rows,pending,error:error.message};
  }
}
