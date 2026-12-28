import {z} from "zod";
import {fail,identifier} from "../format";
import {decimal,type Q} from "../invariance/fraction";
import {type Cycle,checkCycle,Flights,growth,transition} from "./cycles";
import {type Report} from "./assess";
import {type Box,mid,mul,nil,plus,rational,unit} from "./interval";
import {type Model} from "./model";

export const challenge=z.strictObject({
  schedule:z.array(z.strictObject({id:identifier,duration:z.number().positive().max(1e6)})).min(1).max(12).optional(),
  input:z.string().min(1).max(2400).optional(),amplitude:z.number().default(1),repeats:z.number().int().min(1).max(12).default(5)
});
export type Challenge=z.input<typeof challenge>;
export type Plot={
  schedule:Cycle;times:number[];rows:number[][];radii:number[];
  peak:number[];peakTick:number[];range:{lo:string;hi:string}[];
};
const subdivisions=16;
function plot(m:Model,schedule:Cycle,start:Q[],count:number,flights:Flights):Plot{
  const n=m.states.length;
  const times:number[]=[],rows:number[][]=[],radii=start.map(()=>0);
  const peak=start.map(()=>0),peakTick=start.map(()=>0);
  const parts=decimal(subdivisions);
  const rates=schedule.map(l=>flights.at(l.mode,decimal(l.duration).over(parts)));
  let y=start.map(rational);
  let clock=0;
  const push=(elapsed:number)=>{
    const values=y.map((q,i)=>{
      const x=mid(q);
      radii[i]=Math.max(radii[i],Number(q.hi-q.lo)/(2*Number(unit)));
      if(Math.abs(x)>peak[i]){peak[i]=Math.abs(x);peakTick[i]=times.length;}
      return x;
    });
    times.push(elapsed);rows.push(values);
  };
  push(0);
  for(let c=0;c<count;c++){
    for(const [i,leg] of schedule.entries()){
      m.meter.add(n*n*subdivisions);
      for(let k=1;k<=subdivisions;k++){
        y=rates[i].map(row=>row.reduce<Box>((s,v,j)=>plus(s,mul(v,y[j])),nil));
        push(clock+leg.duration*k/subdivisions);
      }
      clock+=leg.duration;
    }
  }
  if(radii.some((v,i)=>v>1e-7*Math.max(1e-9,peak[i])))fail("Shorten the replay to bound interval growth.");
  return {schedule,times,rows,radii,peak,peakTick,range:y.map(t=>({lo:String(t.lo),hi:String(t.hi)}))};
}
// The second curve compares the same sequence of operations with longer
// holds. Compare corresponding handoffs and show both physical clocks.
export function simulate(m:Model,r:Report,raw:Challenge={}){
  const q=challenge.safeParse(raw);
  if(!q.success)fail("Check the cycle, state address and repeat count.");
  const {schedule,input,amplitude,repeats}=q.data;
  const legs=schedule?schedule.map(t=>({mode:m.modes.findIndex(k=>k.id===t.id),duration:t.duration})):r.cycle;
  if(legs.some(x=>x.mode<0))fail("Choose an existing regime for each leg.");
  checkCycle(m,legs);
  if(Math.abs(amplitude)<1e-9||Math.abs(amplitude)>1e9)fail("Use a nonzero disturbance of magnitude 1e-9 to 1e9.");
  const active=input?m.states.findIndex(c=>c.path===input):0;
  if(active<0)fail("Disturb a state inside the chosen boundary.");
  const flights=new Flights(m);
  const bound=growth(transition(m,legs,flights),m.meter);
  if(bound&&r.energy)fail("The replay disagrees with the decay certificate.");
  const start=m.states.map((_,i)=>decimal(i===active?amplitude:0));
  const curve=plot(m,legs,start,repeats,flights);
  const floor=r.floor;
  const guard=floor?plot(m,legs.map(t=>({...t,duration:Math.max(t.duration,floor.hold)})),start,repeats,flights):undefined;
  return {input:m.states[active].path,amplitude,repeats,active,curve,guard,bound,subdivisions};
}
export type Trace=ReturnType<typeof simulate>;
