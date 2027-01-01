import {assemble,type Assembly} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import type {Plan} from "@/domain/studio/continuous/model";
import {certify,verify,maxBytes,type Certified} from "@/domain/studio/continuous/record";
import {play,type Playback,type Choice} from "@/domain/studio/continuous/play";
import {ready} from "../calculation";

export type Input={book:Book;plan:Plan;file?:File;refinements?:number;maxGap?:number}|{expected:string;choice:Choice};
export type Answer={result:Certified}|{playback:Playback}|{error:string};
let system:Assembly|undefined;
let current:Certified|undefined;

self.onmessage=async({data}:MessageEvent<Input>)=>{
  try{
    if("choice" in data){
      if(!system||!current||data.expected!==current.receipt.expected)throw new Error("Review this revision before playing an input.");
      self.postMessage({playback:play(system,current.review,data.choice)} satisfies Answer);
    }else{
      if(data.file&&data.file.size>maxBytes)throw new Error("Choose a continuous review up to 6 MiB.");
      system=assemble(data.book);
      current=data.file?await verify(system,await data.file.text()):await certify(system,data.plan,data.refinements,data.maxGap);
      self.postMessage({result:current} satisfies Answer);
    }
  }catch(e){
    self.postMessage({error:e instanceof Error?e.message:"Review the limits and model."} satisfies Answer);
  }
};
self.postMessage(ready);
