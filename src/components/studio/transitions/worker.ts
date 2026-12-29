import {ready} from "@/components/studio/calculation";
import { assemble } from "@/domain/studio/assemble";
import type { Book } from "@/domain/studio/format";
import { canonicalJson } from "@/domain/runs/version";
import { design, packet, schedule, type Packet, type Request } from "@/domain/studio/transitions/run";

export type Job={input:Request;file?:File};
export type Reply={progress:number}|{error:string}|{packet:Packet;verified?:boolean};

self.onmessage=async({data}:{data:{book:Book;job:Job}})=>{
  try{
    const {book,job}=data;
    const a=assemble(book), d=design(a,job.input), task=schedule(a,d);
    let step=task.next(),previous=performance.now();
    while(!step.done){
      if(performance.now()-previous>130){
        self.postMessage({progress:step.value});
        previous=performance.now();
      }
      step=task.next();
    }
    const result:Reply={packet:await packet(a,d,step.value)};
    if(job.file){
      try{result.verified=canonicalJson(result.packet)===canonicalJson(JSON.parse(await job.file.text()));}
      catch{result.verified=false;}
    }
    self.postMessage(result);
  }catch(e){
    const error=e instanceof Error?e.message:"Unable to plan these rounds.";
    self.postMessage({error:error.slice(0,400)});
  }
};

self.postMessage(ready);
