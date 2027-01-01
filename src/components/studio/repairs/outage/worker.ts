import {ready} from "@/components/studio/calculation";
import type {Book} from "@/domain/studio/format";
import {assemble} from "@/domain/studio/assemble";
import type {RepairModel} from "@/domain/studio/repairs/model";
import {forecast} from "@/domain/studio/repairs/forecast";
import {pin} from "@/domain/studio/repairs/advice";
import {exposure,prepare,type Result} from "@/domain/studio/repairs/outage/report";

export type Selection={rule:string;degree:number;crews:number};
export type Work={book:Book;path:string;model:RepairModel;settings:Selection};
export type Reply={result:Result}|{error:string};

self.onmessage=async({data}:MessageEvent<Work>)=>{
  try{
    const {book,path,settings,model}=data;
    const a=assemble(book);
    const r=forecast(a,path,{...model,crews:settings.crews});
    const review=prepare(r,settings);
    const {quote}=review;
    if(!quote.within){
      self.postMessage({error:"This curve would use "+Math.ceil(quote.bytes/1024/1024)+" MiB, "+
        (quote.work/1e6).toFixed(1)+" million operations and "+quote.terms+
        " clock terms. Reduce the curve degree, simplify this boundary or change the review interval."});
      return;
    }
    const result=await exposure(r,await pin(a,r),review);
    self.postMessage({result});
  }catch(e){
    self.postMessage({error:e instanceof Error?e.message.slice(0,280):"Review the timing inputs."});
  }
};

self.postMessage(ready);
