import {ready} from "@/components/studio/calculation";
import { assemble } from "@/domain/studio/assemble";
import { canonicalJson } from "@/domain/runs/version";
import type { Book } from "@/domain/studio/format";
import type { Packet } from "@/domain/studio/transitions/run";
import { prepareClock, type Clock } from "@/domain/studio/arrival/clock";
import { compute, evidence, replay, type Report, type Replay } from "@/domain/studio/arrival/simulation";

export type Job={clock:Clock;check?:File};
export type Point={plan:number;world:number};
export type Message={book:Book;parent:Packet;job:Job}|{point:Point};
export type Pair={point:Point;base:Replay;responsive?:Replay};
export type Reply={progress:number}|{failure:string}|{file:Report;verified?:boolean}|Pair;

let visit:((v:Point)=>Pair)|undefined;
self.onmessage=async({data}:MessageEvent<Message>)=>{
  try{
    if("point" in data){
      if(!visit)throw Error("Run the timing study before requesting a trace.");
      self.postMessage(visit(data.point));return;
    }
    const {parent,job}=data;
    const a=assemble(data.book),s=prepareClock(a,parent.report,job.clock);
    const gen=compute(a,s);
    let x=gen.next(),previous=performance.now();
    while(!x.done){
      if(performance.now()-previous>120){
        self.postMessage({progress:x.value});
        previous=performance.now();
      }
      x=gen.next();
    }
    const file=await evidence(parent,x.value);
    const result:Reply={file};
    if(job.check){
      try{result.verified=canonicalJson(file)===canonicalJson(JSON.parse(await job.check.text()));}
      catch{result.verified=false;}
    }
    visit=(point)=>{
      const {plan,world}=point;
      const read=(id:number)=>{
        const v=replay(a,s,id,world);
        if(canonicalJson(v.cell)!==canonicalJson(file.report.rows[id*s.budget.worlds+world]))
          throw Error("The timing trace differs from the original run.");
        return v;
      };
      const game=file.report.games.responsive;
      const selected=game.state==="pass"?game.plans?.[world]:undefined;
      const base=read(plan);
      return {point,base,...(selected!==undefined&&{responsive:selected===plan?base:read(selected)})};
    };
    self.postMessage(result);
  }catch(e){
    self.postMessage({failure:e instanceof Error?e.message.slice(0,360):"The timing study stopped."});
  }
};

self.postMessage(ready);
