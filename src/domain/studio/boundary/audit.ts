import type {SimulationResult} from "@/domain/dynamics/simulate";
import {fail} from "../format";
import {inside, type Account, type Place} from "./catalog";

export type Movement = {forward:number;reverse:number;net:number};
export type Crossing = "enter"|"leave"|"internal";
export type Segment = {
  flow:string; name:string; from:Place; to:Place; stage:"direct"|"send"|"receive";
  crossing:Crossing; moved:Movement;
};
export type Entry = Place & {
  opening:number; closing:number; low:number; high:number; received:number; sent:number;
  adjustment:number; positive:number; negative:number; net:number; residual:number; error:number; at:number; consistent:boolean;
};
export type Timeline = {
  times:number[]; visible:number[]; transit:number[]; net:number[]; adjusted:number[]; gap:number[];
};

function finite(x:number){
  if(!Number.isFinite(x))fail("Non-finite material record. Shorten the simulation or inspect the equations.");
  return x;
}

function add(traffic:Movement,v:number){
  if(v>0)traffic.forward+=v;
  if(v<0)traffic.reverse-=v;
  traffic.net+=v;
}
const empty=():Movement=>({forward:0,reverse:0,net:0});
const allowance=(scale:number)=>1e-9*Math.max(1e-24,scale);

/** The audit uses integrated movements, not trapezoids through rendered samples.
 * Direct edges cancel inside a cut. A delayed flow splits into two legs with
 * their own quadrature and an independently observed storage coordinate.
 * Keep each stock's interval check, so two offsetting errors cannot hide. */
export function audit(run:SimulationResult,account:Account,scope:string,first=0,last=run.times.length-1,also:readonly string[]=[]){
  const book=run.material;
  if(!run.ok||!book)fail("Run a complete simulation with material tracing enabled.");
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<0||last>=run.times.length||last<=first)
    fail("Choose a nonempty interval between recorded samples.");
  const len=last-first;
  const values=()=>new Float64Array(len+1);
  const visible=values(),transit=values(),net=values(),adjusted=values(),gap=values();
  const log=new Map<string,{record:Entry;series:ArrayLike<number>;increments:Float64Array}>();
  const traffic=empty();
  let links=0,linkGap=0;
  function reservoir(place:Place,series:ArrayLike<number>){
    if(!inside(place,scope,also))return;
    if(series?.length!==run.times.length)fail("Missing inventory record at "+place.path+".");
    const amounts=place.kind==="stock"?visible:transit;
    let low=Infinity,high=-Infinity,adjustment=0,positive=0,negative=0;
    const increments=values();
    const direct=place.kind==="stock"?book!.adjustments[place.path]:undefined;
    if(direct&&direct.length!==run.times.length-1)fail("Incomplete adjustment record.");
    for(let i=0;i<=len;i++){
      const x=finite(series[first+i]);
      low=Math.min(low,x);high=Math.max(high,x);amounts[i]+=x;
      if(direct&&i){
        const delta=finite(direct[first+i-1]);
        positive+=Math.max(0,delta);negative+=Math.max(0,-delta);
        adjustment+=delta;adjusted[i]+=delta;increments[i]+=delta;
      }
    }
    const record:Entry={...place,opening:series[first],closing:series[last],low,high,adjustment,positive,negative,
      received:0,sent:0,net:0,residual:0,error:0,at:first,consistent:true};
    log.set(place.path,{record,series,increments});
  }
  for(const stock of account.stocks)reservoir(stock,run.series[stock.path]);
  for(const ch of account.channels)if(ch.transit)reservoir(ch.transit,book.stored[ch.received]);
  if(!log.size)fail("This boundary contains no inventory for the selected quantity.");
  const sections:Segment[]=[];
  function leg(flow:string,name:string,from:Place,to:Place,stage:Segment["stage"],sent:string,received=sent){
    const source=log.get(from.path),target=log.get(to.path);
    if(!source&&!target)return;
    const outgoing=book!.movement[sent],incoming=book!.movement[received];
    if(outgoing?.length!==run.times.length-1||incoming?.length!==run.times.length-1)
      fail("Missing material leg at "+flow+".");
    const crossing:Crossing=source&&target?"internal":source?"leave":"enter";
    const moved=empty();
    for(let i=1;i<=len;i++){
      const k=first+i-1;
      const debit=finite(outgoing[k]),credit=finite(incoming[k]);
      // A direct transfer must have equal departures and arrivals even
      // when only one endpoint belongs to the chosen subsystem.
      if(debit!==credit)linkGap=Math.max(linkGap,Math.abs(debit-credit));
      if(source){
        source.increments[i]-=debit;
        if(debit>=0)source.record.sent+=debit;else source.record.received-=debit;
      }
      if(target){
        target.increments[i]+=credit;
        if(credit>=0)target.record.received+=credit;else target.record.sent-=credit;
      }
      add(moved,source?debit:credit);
      if(crossing!=="internal"){
        const value=source?-debit:credit;
        net[i]+=value;add(traffic,value);
      }
    }
    sections.push({flow,name,from,to,stage,crossing,moved});
  }
  for(const ch of account.channels){
    const before=sections.length;
    if(ch.transit){
      leg(ch.path,ch.name,ch.source,ch.transit,"send",ch.sent);
      leg(ch.path,ch.name,ch.transit,ch.target,"receive",ch.received);
    }else leg(ch.path,ch.name,ch.source,ch.target,"direct",ch.sent,ch.received);
    if(sections.length>before)links++;
  }
  const entries:Entry[]=[];
  for(const {record:r,series,increments} of log.values()){
    let total=0,scale=Math.abs(r.opening);
    for(let i=1;i<=len;i++){
      total+=increments[i];
      scale+=Math.abs(increments[i]);
      const drift=finite(series[first+i]-r.opening-total);
      if(Math.abs(drift)>r.error){r.at=first+i;r.error=Math.abs(drift);}
      if(Math.abs(drift)>allowance(scale))r.consistent=false;
    }
    r.net=finite(total);
    r.residual=finite(r.closing-r.opening-total);
    finite(r.sent);finite(r.received);finite(r.adjustment);
    entries.push(r);
  }
  const opening=finite(visible[0]+transit[0]);
  const closing=finite(visible[len]+transit[len]);
  let consistent=entries.every(e=>e.consistent)&&linkGap===0,peak=0,at=first;
  let scale=entries.reduce((acc,e)=>acc+Math.abs(e.opening),0);
  for(let i=1;i<=len;i++){
    scale+=Math.abs(net[i])+Math.abs(adjusted[i]);
    net[i]+=net[i-1];adjusted[i]+=adjusted[i-1];
    gap[i]=finite(visible[i]+transit[i]-opening-net[i]-adjusted[i]);
    if(Math.abs(gap[i])>peak){peak=Math.abs(gap[i]);at=first+i;}
    if(Math.abs(gap[i])>allowance(scale))consistent=false;
  }
  // Distinguish rounding closure from physical validity. Negative
  // deviations and reversing net transfers can be deliberate in a model.
  const history:Timeline={times:run.times.slice(first,last+1),visible:[...visible],transit:[...transit],
    net:[...net],adjusted:[...adjusted],gap:[...gap]};
  const totals={opening,closing,delta:closing-opening,visible:visible[len]-visible[0],
    transit:transit[len]-transit[0],in:finite(traffic.forward),out:finite(traffic.reverse),
    adjustment:adjusted[len],added:finite(entries.reduce((s,e)=>s+e.positive,0)),
    removed:finite(entries.reduce((s,e)=>s+e.negative,0)),expected:net[len]+adjusted[len],residual:gap[len],
    peak,at,linkGap,consistent};
  return {scope,also:[...also],anchor:account.anchor,unit:account.unit,typed:account.typed,
    first,last,start:run.times[first],stop:run.times[last],steps:len,links,entries,sections,totals,history};
}
export type Audit=ReturnType<typeof audit>;
