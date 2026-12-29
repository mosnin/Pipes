import {ready} from "@/components/studio/calculation";
import {tallyClocks,checkClocks,type Receipt,type Log} from "../../../../../integrations/fabric1/clocks.mjs";
import {clockExample} from "@/domain/studio/repairs/rates/example";
export type Source="Stable"|"Changed"|File;
export type Task={source:Source;request:string};
export type Reply={error:string}|{evidence:Receipt;log?:Log};
self.onmessage=async({data}:MessageEvent<Task>)=>{
  try{
    const {source,request}=data;
    let input;
    if(typeof source==="string")input=clockExample(request,source==="Changed");
    else{
      if(source.size>8*1024*1024)throw Error("Use a clock log or totals file no larger than 8 MiB.");
      try{input=JSON.parse(await source.text());}
      catch{throw Error("Choose valid clock log or totals JSON.");}
    }
    const raw=input?.format==="fabric1.clock-log.v1";
    const evidence=await checkClocks(raw?await tallyClocks(input):input,request);
    self.postMessage({evidence,...(raw&&{log:input})});
  }catch(e){
    self.postMessage({error:e instanceof Error?e.message.slice(0,190):"Review the clock log."});
  }
};

self.postMessage(ready);
