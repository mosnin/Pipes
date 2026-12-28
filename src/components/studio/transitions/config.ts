import type { Assembly } from "@/domain/studio/assemble";
import type { Quote } from "@/domain/studio/contributions/model";
import { design, type Prepared } from "@/domain/studio/transitions/run";
import { policy, type Policy, type Rules } from "@/domain/studio/transitions/waves";
import { message } from "../context";

export type Config=Omit<Policy,"bound"|"agents"|"workers"|"rounds">&{
  bound:string;agents:string;rounds:string;workers:Record<string,string>;
};
export function config(r:Rules):Config{
  const value=policy.parse(r);
  return {...value,bound:String(value.bound),agents:String(value.agents),rounds:String(value.rounds??""),
    workers:Object.fromEntries(Object.entries(value.workers).map(([k,v])=>[k,String(v)]))};
}
const numeric=(text:string)=>text.trim()?Number(text):NaN;
export function assess(a:Assembly,quote:Quote|undefined,c:Config):{d?:Prepared;error?:string}{
  if(!quote)return {};
  const rule={
    ...c,agents:numeric(c.agents),bound:numeric(c.bound),rounds:c.rounds?numeric(c.rounds):undefined,
    workers:Object.fromEntries(Object.entries(c.workers).map(([k,v])=>[k,numeric(v)]))
  };
  try{
    const d=design(a,{spec:quote.spec,rule});
    return {d};
  }catch(e){return {error:message(e)};}
}
export function prune(c:Config,changes:Record<string,string>):Config{
  const exists=(path:string)=>Object.hasOwn(changes,path);
  return {...c,workers:Object.fromEntries(Object.entries(c.workers).filter(([path])=>exists(path))),
    before:c.before.filter(pair=>pair.every(exists)),apart:c.apart.filter(pair=>pair.every(exists))};
}
