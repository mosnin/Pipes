import {assemble} from "@/domain/studio/assemble";
import {evaluate} from "@/domain/studio/evaluate";
import type {Book} from "@/domain/studio/format";
import {pin,proposed,resolve,restore,type File} from "@/domain/studio/invariance/record";
import {declared} from "@/domain/studio/invariance/declarations";

export type Query={kind:"check";value?:number}|{kind:"restore";text:string}|{kind:"draft";value:number;expected:string};
export type Ready=ReturnType<typeof resolve>&{file:File;nominal?:{passed:number;total:number}};
export type Answer={kind:"ready";data:Ready}|{kind:"draft";book:Book}|{kind:"issue";message:string};
const reply=(value:Answer)=>self.postMessage(value);

export const receive = async({data}:{data:{book:Book;query:Query}})=>{
  const {query}=data;
  try{
    const a=assemble(data.book);
    if(query.kind==="draft"){
      const next=await proposed(a,query);
      return reply({kind:"draft",book:next.book});
    }
    if(!declared(a))throw Error("Choose limits for the stocks in this system. Add input ranges to test changing loads.");
    const checked=query.kind==="restore"?await restore(a,query.text):resolve(a,undefined,query.value);
    const file=await pin(a,checked.result);
    let nominal;
    try{
      const measurements=evaluate(a,checked.result.spec.settings).readings.filter(t=>t.pass!==undefined);
      if(measurements.length)nominal={passed:measurements.filter(t=>t.pass).length,total:measurements.length};
    }catch{/* The ordinary simulation is only an additional comparison. */}
    reply({kind:"ready",data:{...checked,file,...(nominal?{nominal}:{})}});
  }catch(e){reply({kind:"issue",message:e instanceof Error?e.message:"Could not check the operating limits."});}
};
