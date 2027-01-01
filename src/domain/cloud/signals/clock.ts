import type {Task} from "../plan";

// The earlier a worker takes its observation, the sooner the round
// closes. Stress the full delay from the start of the successful attempt.
// Failed attempts consume time but supply no reading.
export class SignalClock {
  private readonly deadlines=new Map<string,number>();
  private remaining=Infinity;
  private count=0;
  private earliest=Infinity;
  private first?:string;

  start(t:Task,now:number) {
    if(t.signal?.kind!=="collect")return;
    const review=t.duties![0].group;
    const due=now+t.signal.freshMs;
    if(due<(this.deadlines.get(review)??Infinity))this.deadlines.set(review,due);
    if(due<this.earliest){this.first=review;this.earliest=due;}
  }
  get expiry(){return this.earliest+1;}
  get review(){return this.first;}

  close(t:Task,now:number){
    if(t.signal?.kind!=="review")return;
    const due=this.deadlines.get(t.id);
    if(due===undefined||due<now)throw Error("The scheduler attempted a review without fresh readings.");
    this.count++;
    this.remaining=Math.min(this.remaining,due-now);
    this.deadlines.delete(t.id);
    if(this.first===t.id){
      this.first=undefined;
      this.earliest=Infinity;
      for(const [id,d] of this.deadlines)if(d<this.earliest){this.earliest=d;this.first=id;}
    }
  }

  result(now:number){
    return {reviewed:this.count,...(this.count?{marginMs:this.remaining}:{}),
      ...(this.expiry<=now?{expired:this.first}:{} )};
  }
}
