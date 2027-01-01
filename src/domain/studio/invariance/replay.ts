import {createStepper,finiteDynamics} from "@/domain/dynamics/simulate";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {conditionValues,type Check,type Row} from "./solve";

// Challenge the symbolic result through the ordinary numerical compiler.
// Never infer an all-time statement from this independent finite trace.
export function replayLimit(a:Assembly,report:Check,row:Row,trial?:number){
  if(trial!==undefined&&(!report.spec.tune||!Number.isFinite(trial)||trial<report.spec.tune.lo||trial>report.spec.tune.hi))
    fail("Choose a comparison setting within the operating study.");
  const point=conditionValues(report,row);
  const settings={...report.spec.settings};
  for(const axis of report.axes)if(axis.kind==="input"||axis.kind==="setting")settings[axis.path]=point[axis.path].approx();
  if(trial!==undefined)settings[report.spec.tune!.path]=trial;
  const duration=Math.min(a.book.time.stop-a.book.time.start,4*a.book.time.dt);
  const trace=(steps:number)=>{
    const dt=duration/steps;
    const opts={dt,method:"rk4" as const,overrides:settings};
    const {stepper:s}=createStepper(a.root.graph,opts);
    if(!s||s.stocks.length!==report.spec.stocks.length||!Number.isFinite(dt)||dt<=0)
      fail("Check the operating study and sample duration.");
    const stocks=row.kind==="initial"?[...s.initial.stocks]:s.stocks.map(id=>point[id].approx());
    let state={...s.initial,stocks} as typeof s.initial;
    const d=finiteDynamics(s.compiled,opts,0);
    const slope=row.kind==="rate"?d.rates(stocks)[s.stocks.indexOf(row.path)]:undefined;
    const times:number[]=[],values:number[]=[];
    for(let i=0;i<=steps;i++){
      const sample=s.observe(state,{},dt).values[row.path];
      if(!Number.isFinite(sample))fail("The numerical replay diverged. Shorten the model step.");
      times.push(i*dt);values.push(sample);
      if(i<steps)state=s.step(state,{},dt).next;
    }
    const signed=(x:number)=>row.side==="lower"?x:-x;
    const margin=signed(slope??values[0]-row.edge.approx());
    const edge=row.edge.approx();
    const outside=values.findIndex(v=>signed(v-edge)<-1e-10*Math.max(1,Math.abs(edge)));
    const extreme=row.side==="lower"?Math.min(...values):Math.max(...values);
    if(!Number.isFinite(margin))fail("A numerical rate overflowed.");
    return {times,values,margin,extreme,first:outside<0?null:times[outside]};
  };
  const coarse=trace(32),fine=trace(64);
  const drift=Math.max(...coarse.values.map((v,i)=>Math.abs(v-fine.values[2*i])));
  const expected=row.worst.b.approx()+row.worst.m.approx()*(trial??report.window?.x.approx()??0);
  const mismatch=Math.abs(fine.margin-expected);
  const agrees=mismatch<=1e-8*Math.max(1,Math.abs(expected),Math.abs(fine.margin));
  return {...fine,drift,mismatch,agrees,expected,settings};
}
