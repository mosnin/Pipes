import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {snapshot,type StudyRecord} from "@/domain/studio/release";
import type {Study} from "@/domain/studio/study";
import {screeningOnly,type Plan} from "@/domain/studio/sweep/plan";
import {combine,type Piece,type Result} from "@/domain/studio/sweep/reduce";
import type {Session} from "../library";

export type LocalState={
  done:Piece[];active:number[];running:boolean;checking:boolean;
  attempts:number;result?:Result;record?:StudyRecord;issue?:string;
};

/** One isolated session per sample workspace. Leaving the screen stops
 * unfinished groups. Completed receipts survive navigation in this tab. */
export class LocalSearch {
  private state:LocalState={done:[],active:[],running:false,checking:false,attempts:0};
  private workers=new Set<Worker>();
  private subscriptions=new Set<()=>void>();
  private epoch=0;

  constructor(readonly plan:Plan,private book:Book){}
  subscribe=(f:()=>void)=>{this.subscriptions.add(f);return ()=>{this.subscriptions.delete(f);};};
  read=()=>this.state;
  private set(patch:Partial<LocalState>){
    this.state={...this.state,...patch};
    for(const fn of this.subscriptions)fn();
  }
  halt=(issue?:string)=>{
    ++this.epoch;
    for(const w of this.workers)w.terminate();
    this.workers.clear();
    this.set({active:[],running:false,checking:false,issue});
  };
  ready(){
    const done=new Set(this.state.done.map(p=>p.part));
    return Array.from({length:this.plan.quote.parts},(_,i)=>i).filter(i=>!done.has(i)&&!this.state.active.includes(i));
  }
  run(limit:number,single?:number){
    if(this.state.running||this.state.checking||this.state.result)return;
    const queue=this.ready().filter(i=>single===undefined||i===single);
    if(!queue.length)return;
    const epoch=++this.epoch;
    const safe=screeningOnly(this.plan);
    const count=Math.min(queue.length,Math.max(1,Math.min(4,Math.floor(limit))));
    this.set({running:true,issue:undefined});
    try{
      for(let n=0;n<count;n++){
        const w=new Worker(new URL("./worker.ts",import.meta.url),{type:"module"});
        this.workers.add(w);
        let part=queue.shift()!;
        const send=(first=false)=>{
          this.set({active:[...this.state.active,part],attempts:this.state.attempts+1});
          w.postMessage(first?{part,book:this.book,plan:safe}:{part});
        };
        w.onerror=e=>{if(epoch===this.epoch)this.halt(e.message||"Could not start a worker.");};
        w.onmessage=({data}:{data:{receipt?:Piece;error?:string}})=>{
          if(epoch!==this.epoch||!this.workers.has(w))return;
          const p=data.receipt;
          if(!p||p.plan!==this.plan.quote.id||p.part!==part)
            return this.halt(data.error||"A worker returned a different group.");
          this.set({done:[...this.state.done,p],active:this.state.active.filter(i=>i!==part)});
          if(queue.length){part=queue.shift()!;send();}
          else{
            w.terminate();
            this.workers.delete(w);
            if(!this.workers.size)this.set({running:false});
          }
        };
        send(true);
      }
    }catch(e){this.halt(e instanceof Error?e.message:"Could not start this search.");}
  }
  async freeze(){
    if(this.state.running||this.state.checking||this.state.result)return;
    const epoch=++this.epoch;
    this.set({checking:true,issue:undefined});
    try{
      const result=await combine(assemble(this.book),this.plan,this.state.done);
      if(epoch===this.epoch)this.set({result,checking:false});
    }catch(e){if(epoch===this.epoch)this.halt(e instanceof Error?e.message:"The groups did not agree.");}
  }
  async confirm(session:Session){
    const {result,record}=this.state;
    if(!result||this.state.checking||record)return;
    const epoch=++this.epoch;
    this.set({checking:true,issue:undefined});
    try{
      const w=new Worker(new URL("./confirm.ts",import.meta.url),{type:"module"});
      this.workers.add(w);
      w.onerror=e=>{if(epoch===this.epoch)this.halt(e.message||"Could not start the verification.");};
      w.onmessage=async({data}:{data:{study?:Study;error?:string}})=>{
        if(epoch!==this.epoch||!this.workers.has(w))return;
        w.terminate();
        this.workers.delete(w);
        if(!data.study)return this.halt(data.error||"Could not confirm.");
        try{
          const saved=await session.accept(this.plan.quote.release,data.study);
          if(epoch===this.epoch)this.set({record:saved,checking:false});
        }catch(e){if(epoch===this.epoch)this.halt(e instanceof Error?e.message:"Could not record study.");}
      };
      w.postMessage({book:this.book,plan:this.plan,result});
    }catch(e){this.halt(e instanceof Error?e.message:"Could not start verification.");}
  }
}

export async function createSearch(session:Session,book:Book,plan:Plan){
  const {id,release}=plan.quote;
  const original=session.sweeps.get(id);
  if(original)return original;
  const source=await snapshot(assemble(book));
  if(source.id!==release)throw Error("The model changed. Check the search again.");
  session.save(source);
  const prior=session.sweeps.get(id);
  if(prior)return prior;
  if(session.sweeps.size>=12){
    const oldest=[...session.sweeps].find(([,s])=>!s.read().running&&!s.read().checking);
    if(!oldest)throw Error("Finish one of the active searches first.");
    session.sweeps.delete(oldest[0]);
  }
  const job=new LocalSearch(plan,book);
  session.sweeps.set(id,job);
  return job;
}
