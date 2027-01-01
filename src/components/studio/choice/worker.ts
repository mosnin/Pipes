import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {bytes,type Plan} from "@/domain/studio/choice/grid";
import {createDesk,verify,type Assessment,type Progress} from "@/domain/studio/choice/study";
import {ready} from "../calculation";

export type Input={book:Book;plan:Plan;file?:File};
export type Answer={result:Assessment;reused:boolean;verified:boolean}|{progress:Progress}|{error:string};
const run=createDesk();
self.onmessage=async({data}:MessageEvent<Input>)=>{
  const report=(progress:Progress)=>self.postMessage({progress} satisfies Answer);
  try{
    const a=assemble(data.book);
    if(data.file){
      if(data.file.size>bytes*2)throw Error("Choose a policy review up to 2 MiB.");
      const result=await verify(a,await data.file.text(),report);
      self.postMessage({result,reused:false,verified:true} satisfies Answer);
    }else{
      const answer=await run(a,data.plan,report);
      self.postMessage({...answer,verified:false} satisfies Answer);
    }
  }catch(e){
    self.postMessage({error:e instanceof Error?e.message:"Check the conditions and settings."} satisfies Answer);
  }
};
self.postMessage(ready);
