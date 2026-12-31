import { SurfaceButton } from "@/components/ui/button";
import {useState} from "react";
import type {Report} from "@/domain/studio/scale/receipt";
import type {Summary} from "@/domain/studio/scale/study";
import {prettyUnit} from "@/domain/studio/evaluate";
import {Action} from "@/components/cloud/ui";
import {Menu} from "../controls";

export const amount=(n:string|number|bigint)=>BigInt(n).toLocaleString("en-US");
export const change=(n:string)=>(BigInt(n)>0n?"+":"")+amount(n);
export function ratio(n:string,d:string){
  const x=BigInt(n),y=BigInt(d);
  return y===0n?0:Number(x*1000000n/y)/10000;
}
export function pct(n:string,d:string){
  if(!BigInt(d))return "—";
  const v=ratio(n,d);
  if(BigInt(n)>0n&&v<.01)return "<0.01%";
  if(n!==d&&v>=99.995)return ">99.99%";
  return Number(v.toFixed(2))+"%";
}
type Choose=(id:string)=>void;

export function Outcome({s,play}:{s:Report;play:Choose}){
  const r=s.root;
  const rows=[
    ["All selected",r.selected],
    ["Unresolved",r.unknown.count,r.unknown.first],
    ["Local misses",r.local.count,r.local.first],
    ["Pass locally",r.eligible],
    ["Over capacity",r.held.count,r.held.first],
    ["Within limits",r.fit.count,r.fit.first]
  ];
  return <div className="rg-outcome st-block">
    <div className="pg-line"><h3>Joint outcomes</h3><small>Replay one case on the full system</small></div>
    {rows.map(([name,n,id],i)=>i===1&&n==="0"?null:
      <div key={name} className="rg-item" data-total={i===3||i===5}>
        <span>{name}</span><b>{amount(n!)}</b>
        {id!==undefined?<Action onClick={()=>play(id)} aria-label={"Replay "+name+" #"+id}>#{id}</Action>:<span/>}
      </div>)}
    <small>Cases that fail local checks leave the count before shared limits apply. A combination appears once even if several checks fail.</small>
  </div>;
}

function Meter({n,d}:{n:string;d:string}){
  return <span className="rg-meter" aria-hidden="true"><span style={{width:ratio(n,d)+"%"}}/></span>;
}

export function Hierarchy({s}:{s:Report}){
  const [focus,set]=useState(""),[open,expand]=useState<string[]>([]);
  const children=new Map<string,Summary[]>();
  for(const b of s.groups){
    if(!b.path)continue;
    const parent=b.path.split(".").slice(0,-1).join(".");
    const list=children.get(parent)??[];
    list.push(b);children.set(parent,list);
  }
  const rows:{b:Summary;level:number}[]=[];
  function visit(b:Summary,level:number){
    rows.push({b,level});
    if(!level||open.includes(b.path))children.get(b.path)?.forEach(child=>visit(child,level+1));
  }
  visit(s.root,0);
  const branch=rows.find(t=>t.b.path===focus)?.b??s.root;
  const all=rows.length===s.groups.length;
  return <div className="st-block rg-tree">
    <div className="pg-line"><h3>Containment</h3>
      {s.groups.length>1&&<Action onClick={()=>{expand(all?[]:s.groups.filter(b=>b.children).map(v=>v.path));set("");}}>
        {all?"Collapse all":"Expand all"}</Action>}</div>
    <div className="rg-node"><small>System</small><small>Local pass</small><small>Within limits</small></div>
    {rows.map(({b,level})=><SurfaceButton surface="loadNode" type="button" key={b.path}
      aria-label={"Inspect "+(b.path||b.name)} aria-pressed={branch.path===b.path}
      aria-expanded={b.children&&level?open.includes(b.path):undefined}
      onClick={()=>{
        set(b.path);
        if(level&&b.children)expand(open.includes(b.path)?open.filter(x=>x!==b.path):[...open,b.path]);
      }}>
      <span style={{paddingInlineStart:Math.min(level,4)*12}}>
        {level>0&&b.children>0&&(open.includes(b.path)?"− ":"+ ")}
        {b.name}</span>
      <span>{pct(b.eligible,b.selected)}</span>
      <span><Meter n={b.fit.count} d={b.eligible}/>{pct(b.fit.count,b.eligible)}</span>
    </SurfaceButton>)}
    <div className="rg-focus">
      <b>{branch.path||branch.name}</b>
      <small>{branch.children?branch.children+" children":"Local model "+(branch.model!+1)} · {amount(branch.eligible)} of {amount(branch.selected)} pass local checks</small>
      <small>{amount(branch.fit.count)} fit the full pool limits if this system runs alone.</small>
      {s.pools.map((v,j)=><div key={v.id} className="pg-line">
        <span>{v.name}</span>
        <span>{branch.peak?amount(branch.peak[j])+" / "+amount(v.proposed)+" "+prettyUnit(v.unit):"No local pass"}</span>
        {branch.children>0&&<small>{branch.exclusive[j]?"Largest child":"Sum of children"}{branch.own[j]?" + "+amount(branch.own[j]):""}</small>}
      </div>)}
    </div>
    <small>Local pass uses the selected loads. Within limits uses only local passes. Individual shares may compete for the same reserve.</small>
  </div>;
}

export function Demand({s,play}:{s:Report;play:Choose}){
  const [pick,set]=useState(0),[page,move]=useState(0),[filter,narrow]=useState("All");
  const rows=s.buckets.filter(b=>filter==="All"||(filter==="Fits"?b.fits:!b.fits));
  const chosen=rows[pick];
  const offset=page*8;
  const pair=s.pools.length===2&&s.buckets.length<=320;
  return <div className="st-block rg-demand">
    <div className="pg-line"><h3>{s.buckets.length} demand totals</h3>
      <Menu label="Filter totals" options={["All","Fits","Over"]} value={filter} choose={v=>{set(0);move(0);narrow(v);}}/></div>
    {pair&&rows.length>0&&<Plot s={s} rows={rows} index={pick} select={i=>{set(i);move(Math.floor(i/8));}}/>}
    {chosen&&<div className="rg-focus">
      <div className="pg-line">
        <b data-grade={chosen.fits?"ok":"over"}>{chosen.fits?"Within limits":"Over capacity"}</b>
        <Action onClick={()=>play(chosen.first!)}>Replay #{chosen.first}</Action>
      </div>
      {s.pools.map((v,j)=><div className="pg-line" key={j}>
        <span>{v.name}</span><span>{amount(chosen.values[j])} / {amount(v.proposed)} {prettyUnit(v.unit)}</span>
      </div>)}
      <small>{amount(chosen.count)} combinations · {pct(chosen.count,s.root.eligible)} of local passes</small>
    </div>}
    <div className="rg-bucket"><small>Pool demand</small><small>Combinations</small><small>Result</small></div>
    {rows.slice(offset,offset+8).map((v,k)=><SurfaceButton key={v.first} type="button" aria-pressed={chosen===v}
      aria-label={"Demand total "+(offset+k+1)} surface="loadBucket" onClick={()=>set(offset+k)}>
      <span>{v.values.length?v.values.map(amount).join(" / "):"No pools"}</span>
      <span>{amount(v.count)}</span><span data-grade={v.fits?"ok":"over"}>{v.fits?"Fits":"Over"}</span>
    </SurfaceButton>)}
    {!rows.length&&<small>No demand totals in this selection.</small>}
    {rows.length>8&&<div className="pg-line">
      <Action disabled={!page} onClick={()=>{move(page-1);set(offset-8);}}>Previous totals</Action>
      <small>{offset+1}–{Math.min(offset+8,rows.length)} of {rows.length}</small>
      <Action disabled={offset+8>=rows.length} onClick={()=>{move(page+1);set(offset+8);}}>Next totals</Action>
    </div>}
  </div>;
}

function Plot({s,rows,index,select}:{s:Report;rows:Report["buckets"];index:number;select:(i:number)=>void}){
  const bound=(j:number)=>{
    const values=rows.map(b=>b.values[j]);
    return [Math.min(...values),Math.max(...values)];
  };
  const [left,right]=bound(0),[low,high]=bound(1),[x,y]=s.pools;
  const yPos=(v:number)=>high===low?103:181-155*(v-low)/(high-low);
  const xPos=(v:number)=>left===right?274:48+452*(v-left)/(right-left);
  const xx=xPos(x.proposed),yy=yPos(y.proposed);
  const space=Math.max(0,Math.max(String(high).length-2,String(right).length-3)*10);
  return <figure className="rg-chart">
    <figcaption>{y.name} · {prettyUnit(y.unit)}</figcaption>
    <svg viewBox={[-space,0,530+2*space,224].join(" ")} aria-label="Demand pairs by pool" role="group">
      {[...new Set([low,Math.round((low+high)/2),high])].map(v=><g key={v}>
        <line x1="34" x2="512" y1={yPos(v)} y2={yPos(v)} className="rg-line"/>
        <text textAnchor="end" x="31" y={yPos(v)+4}>{v}</text>
      </g>)}
      {[...new Set([left,Math.round((left+right)/2),right])].map(v=>
        <text key={v} textAnchor="middle" x={xPos(v)} y="207">{v}</text>)}
      {left!==right&&left<=x.proposed&&x.proposed<=right&&<line x1={xx} y1="13" x2={xx} y2="193" className="rg-limit"/>}
      {low!==high&&low<=y.proposed&&y.proposed<=high&&<line x1="34" y1={yy} x2="512" y2={yy} className="rg-limit"/>}
      {rows.map((v,i)=><circle key={v.first} cx={xPos(v.values[0])} cy={yPos(v.values[1])}
        r={i===index?6:4.3} data-grade={v.fits?"ok":"over"} role="button" aria-pressed={index===i}
        tabIndex={index===i?0:-1} aria-label={v.values.join(" / ")+" · "+(v.fits?"Fits":"Over")}
        onClick={()=>select(i)}
        onKeyDown={e=>{
          const direction=["ArrowLeft","ArrowUp"].includes(e.key)?-1:["ArrowRight","ArrowDown"].includes(e.key)?1:0;
          if(e.key==="Enter"||e.key===" "){e.preventDefault();select(i);return;}
          if(!direction)return;
          e.preventDefault();
          const n=Math.max(0,Math.min(rows.length-1,i+direction));
          select(n);e.currentTarget.parentElement?.querySelectorAll("circle")[n]?.focus();
        }}><title>{v.values.join(" / ")+" · "+amount(v.count)}</title></circle>)}
    </svg>
    <figcaption>{x.name} · {prettyUnit(x.unit)}</figcaption>
    <small>Each point represents a distinct pair. Dashed lines mark limits in view. Select a point or use the table below.</small>
  </figure>;
}

export function Costs({s,compare}:{s:Report;compare?:(limits:Record<string,number>)=>void}){
  const f=s.investment;
  if(!f)return <p className="st-block">Choose a budget to compare the cheapest ways to increase coverage.</p>;
  return <div className="st-block rg-costs">
    <div className="pg-line"><h3>Budget options</h3>
      <small>{f.enumerated} allocations tested</small></div>
    <p>The best count costs {amount(f.selected.cost)} of {amount(f.budget)}. Rows show the first cost at each improvement. Unit prices are fixed.</p>
    <small>Limits in order · {s.pools.map(p=>p.name).join(" / ")}</small>
    <div className="rg-price"><small>Cost</small><small>Pool limits</small><small>Within limits</small></div>
    {f.frontier.map(v=><div key={v.cost} className="rg-price" data-total={f.selected.cost===v.cost}>
      <span>{amount(v.cost)}</span><span>{v.limits.map(amount).join(" / ")}</span>
      <span><Meter n={v.fit} d={s.root.eligible}/>{pct(v.fit,s.root.eligible)}</span>
      {compare&&<Action aria-label={"Use limits at cost "+v.cost} onClick={()=>compare(
        Object.fromEntries(s.pools.map((k,i)=>[k.id,v.limits[i]])))}>Use</Action>}
    </div>)}
    <small>Use sets up a comparison only. It leaves the original resource limits intact.</small>
  </div>;
}
