"use client";

import {useEffect,useMemo,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Input} from "@/components/ui/input";
import {assemble,type Assembly} from "@/domain/studio/assemble";
import {evaluate,type Result} from "@/domain/studio/evaluate";
import {materialize,type Study} from "@/domain/studio/study";
import {message,number,useStudio} from "../context";
import {Menu,toggleList} from "../controls";

const required=["plant.position","plant.angle","plant.load_pos","plant.load_vel","plant.drive.force","goal","length","payload"];
export const hasMotion=(a:Assembly)=>a.book.root==="crane"&&a.book.time.unit==="s"&&required.every(k=>a.variables.has(k));
const measures=["Position","Swing","Force"] as const;
type Metric=typeof measures[number];
const keys={Position:"plant.load_pos",Swing:"plant.angle",Force:"plant.drive.force"};
const units={Position:"m",Swing:"rad",Force:"N"};
const series=(r:Result)=>r.run.series;
const muted="var(--text-tertiary)",active="var(--info-text)",rail="var(--line-strong)",back="var(--surface-canvas)";
function fixed(v:number,d=2){return Math.abs(v)<1e4?Number(v.toFixed(d)).toFixed(d):number(v,true);}
function bounds(v:number[]){
  let lo=0,hi=0;
  for(const x of v){if(x<lo)lo=x;if(x>hi)hi=x;}
  return {lo,hi,span:Math.max(hi-lo,1e-10)};
}
function replay(a:Assembly,s:Study,id:number,k:number) {
  const t=s.trials.find(t=>t.candidate===id&&t.phase==="finer"&&t.scenario===k);
  if(!t||t.error)throw Error(t?.error??"This design has no recorded half-step trial for this case.");
  const settings=[...s.spec.design,...s.spec.validation][k];
  const model=assemble(materialize(a,s.candidates[id]));
  const result=evaluate(model,settings,true,false,s.spec.exercise);
  if(!hasMotion(model)||result.run.times.length!==t.samples||result.readings.length!==t.observations.length||
    result.readings.some((r,i)=>Math.abs(r.value-t.observations[i])>1e-9*Math.max(1,Math.abs(r.value))))
    throw Error("Replay differs from the recorded measurements. Repeat the study.");
  return result;
}

export function Motion({study,id=0}:{study?:Study;id?:number}){
  const {a,report}=useStudio();
  const [which,select]=useState("0");
  const cases=study?[...study.spec.design,...study.spec.validation].flatMap((c,k)=>{
    if(!study.trials.some(t=>t.phase==="finer"&&t.scenario===k&&t.candidate===id))return [];
    const count=study.spec.design.length;
    const name=k>=count?"Reserved "+(k-count+1):"Design "+(k+1);
    const label=[name,c.payload!=null?number(c.payload)+" kg":"",c.length!=null?number(c.length)+" m":""].filter(Boolean).join(" · ");
    return [{value:String(k),label}];
  }):[];
  const chosen=cases.find(c=>c.value===which)??cases[0];
  const k=Number(chosen?.value??0);
  const pair=useMemo(()=>{
    try{
      const current=study?replay(a,study,id,k):report;
      const installed=study&&id?replay(a,study,0,k):undefined;
      if(!current||!current.run.times.length||[current,installed].some(r=>r&&required.some(x=>!series(r)[x]?.length)))
        throw Error("Check the drive and load series to enable motion replay.");
      if(installed&&installed.run.times.length!==current.run.times.length)throw Error("Replay clocks differ.");
      return {current,installed};
    }catch(err){return {error:message(err)};}
  },[a,study,report,id,k]);
  return <div className="st-block st-list jd-motion">
    <div className="st-strip">
      <h3>{study?(id?"Design "+id:"Baseline")+" · Half step":"Installed crane"}</h3>
      {chosen&&<Menu label="Operating case" options={cases} value={chosen.value} choose={select}/>}
    </div>
    {pair.current?<Replay key={k+"-"+id} current={pair.current} installed={pair.installed} id={id}/>:<p role="alert">{pair.error}</p>}
  </div>;
}

// A common metric scale preserves the actual cable angle. Both silhouettes and
// every trace point come from the same two integrations, with no tweening.
function geometry(all:Result[]){
  const x:number[]=[],y:number[]=[];
  for(const r of all){
    const s=series(r);
    r.run.times.forEach((_,i)=>{
      x.push(s["plant.position"][i],s["plant.load_pos"][i],s.goal[i]);
      y.push(s.length[i]*Math.cos(s["plant.angle"][i]));
    });
  }
  const h=bounds(x),v=bounds(y);
  const scale=Math.min(430/h.span,145/v.span);
  const X=(n:number)=>260+scale*(n-(h.hi+h.lo)/2);
  const Y=(n:number)=>117+scale*(n-(v.hi+v.lo)/2);
  return {X,Y,railY:Y(0),left:X(h.lo)-26,right:X(h.hi)+26};
}

function Gantry({all,at}:{all:Result[];at:number}){
  const {X,Y,railY:y,left,right}=useMemo(()=>geometry(all),[all]);
  const s=series(all[0]),goal=s.goal[at],dest=X(goal),start=X(0);
  const line=(from:number,to:number)=>"M"+from+" "+(y-11)+" H"+to+" v6 H"+from+" Z";
  return <svg className="jd-gantry" role="img" aria-label={"Crane at "+fixed(all[0].run.times[at],3)+" seconds. Destination "+number(goal)+" metres."}
    viewBox="0 0 520 236">
    <path d={line(left,right)} stroke={muted} fill="var(--surface-rail)"/>
    {[left,right].map(x=><path key={x} d={"M"+x+" "+(y-16)+" v15"} stroke={muted} strokeWidth={3}/>)}
    <g stroke={rail} strokeWidth={1}>
      {Array.from({length:21},(_,i)=><path key={i} d={"M"+(left+(right-left)*i/20)+" "+(y-15)+" v"+(i%5?3:5)}/>)}
    </g>
    <path d={"M"+start+" "+y+" V207 M"+dest+" "+y+" V207"} stroke={muted} strokeDasharray="3 4" opacity=".7"/>
    <path d={"M"+(dest-17)+" 207 h34"} stroke={active} strokeWidth="1.5"/>
    <g fill={muted} fontSize={13} textAnchor="middle">
      {Math.abs(start-dest)>75&&<text x={start} y={226}>0 m</text>}
      <text x={Math.max(68,Math.min(452,dest))} y={226}>Target {number(goal,true)} m</text>
    </g>
    {all.map((r,j)=>{
      const values=series(r);
      const x=X(values["plant.position"][at]),px=X(values["plant.load_pos"][at]);
      const py=Y(values.length[at]*Math.cos(values["plant.angle"][at]));
      const color=j?muted:active;
      const force=values["plant.drive.force"][at];
      const d=Math.sign(force),arrow=x+d*(23+Math.min(52,Math.abs(force)*.68));
      return <g key={j} stroke={color} fill={back} strokeWidth="1.6" opacity={j?.75:1}>
        <path d={"M"+x+" "+y+" L"+px+" "+py} strokeDasharray={j?"4 3":undefined}/>
        <g transform={"translate("+x+","+y+")"}>
          <rect x="-16" y="-18" width="32" height="19" rx="3"/>
          <path d="M-9 -8 H9 M-9 -13 H9" opacity=".48"/>
          {[-9,9].map(q=><circle key={q} cx={q} cy={-2} r="3"/>)}
          <circle r="2.5" fill={color}/>
        </g>
        <g transform={"translate("+px+","+py+")"}>
          <rect x="-13" y="-9" width="26" height="18" rx="2"/>
          <rect x="-12.5" y="-8.5" width="25" height="17" rx="2" fill={color} opacity={j?.12:.26}/>
          <path d="M-6 -9 V9 M6 -9 V9" opacity=".7"/>
        </g>
        {!!d&&Math.abs(force)>2&&<path d={"M"+(x+d*18)+" "+(y-8)+" H"+arrow+" m"+(-5*d)+" -4 l"+(5*d)+" 4 l"+(-5*d)+" 4"} fill="none"/>}
      </g>;
    }).reverse()}
  </svg>;
}

function Trace({all,at,metric,seek}:{all:Result[];at:number;metric:Metric;seek:(at:number)=>void}){
  const times=all[0].run.times;
  const last=times.length-1;
  const data=useMemo(()=>{
    const rows=all.map(r=>series(r)[keys[metric]]);
    const {hi,span}=bounds(rows.flat());
    const Y=(v:number)=>6+64*(hi-v)/span;
    const paths=rows.map(values=>{
      const stride=Math.max(1,Math.floor(values.length/1200));
      return values.map((value,i)=>i%stride&&i!==last?"":(i?"L":"M")+(i*600/Math.max(1,last)).toFixed(2)+" "+Y(value).toFixed(2)).join("");
    });
    return {paths,y:Y(0)};
  },[all,last,metric]);
  const where=at*600/Math.max(1,last);
  return <div className="jd-trace">
    <svg viewBox="0 0 600 76" preserveAspectRatio="none" aria-hidden>
      <path d={"M0 "+data.y+"H600"} stroke={rail} strokeDasharray="2 3"/>
      {data.paths.map((d,i)=><path d={d} key={i} fill="none" stroke={i?muted:active} strokeDasharray={i?"4 3":undefined} strokeWidth={1.6} vectorEffect="non-scaling-stroke"/>).reverse()}
      <path d={"M"+where+" 0V76"} stroke="var(--text-primary)" strokeWidth="1.2"/>
    </svg>
    <Input density="compact" aria-label="Crane time" aria-valuetext={fixed(times[at],3)+" seconds"} type="range"
      min={0} max={last} step={1} value={at} onChange={e=>seek(Number(e.target.value))}/>
  </div>;
}

function Replay({current,installed,id}:{current:Result;installed?:Result;id:number}){
  const {times,dt}=current.run;
  const all=useMemo(()=>installed?[current,installed]:[current],[current,installed]);
  const [metric,select]=useState<Metric>("Swing");
  const last=times.length-1;
  const [index,go]=useState(()=>Math.min(last,Math.round(1/dt)));
  const at=Math.min(last,index);
  const [from,play]=useState<number>();
  useEffect(()=>{
    if(from===undefined)return;
    let frame=0;
    const start=performance.now();
    const draw=(now:number)=>{
      const i=Math.min(last,from+Math.floor(Math.max(0,now-start)/(1000*dt)));
      go(i);
      if(i===last)play(undefined);
      else frame=requestAnimationFrame(draw);
    };
    frame=requestAnimationFrame(draw);
    return ()=>cancelAnimationFrame(frame);
  },[from,dt,last]);
  const seek=(v:number)=>{play(undefined);go(v);};
  const s=series(current);
  return <>
    <div className="jd-instrument">
      <div className="jd-readouts">
        <div><small>Load</small><strong>{number(s.payload[at])} kg</strong></div>
        <div><small>Cable</small><strong>{number(s.length[at])} m</strong></div>
        <div><small>Position</small><strong>{fixed(s["plant.load_pos"][at],3)} m</strong></div>
        <div><small>Sway</small><strong>{fixed(s["plant.angle"][at],3)} rad</strong></div>
      </div>
      <Gantry all={all} at={at}/>
      <div className="st-strip jd-live">
        {toggleList(measures,metric,select,"Motion reading")}
        <span>{all.map((r,j)=><small key={j}>{j||!id?"Installed":"Design "+id} · {fixed(series(r)[keys[metric]][at],metric==="Force"?1:3)} {units[metric]}</small>)}</span>
      </div>
      <Trace all={all} at={at} metric={metric} seek={seek}/>
      <div className="st-strip">
        <div className="st-actions">
          <Action type="button" onClick={()=>play(from===undefined?(at===last?0:at):undefined)}>{from===undefined?"Play":"Pause"}</Action>
          <Action type="button" onClick={()=>seek(0)}>Reset</Action>
        </div>
        <output>{fixed(times[at],3)} / {number(times[last])} s</output>
      </div>
    </div>
    <small>Drag the trace to seek. The arrow shows drive direction. {installed&&"Dashed lines show the installed design. "}Illustrative simulation.</small>
  </>;
}
