import { SurfaceButton } from "@/components/ui/button";
import {useMemo,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Input} from "@/components/ui/input";
import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {resolve,type Installation} from "@/domain/studio/modes/compile";
import {compile,drivers as schema,type Driver} from "@/domain/studio/scale/drivers";
import type {Report} from "@/domain/studio/scale/receipt";
import {Field,Menu} from "../controls";
import type {Run} from "./inputs";
import {amount} from "./profiles";
import {prettyUnit} from "@/domain/studio/evaluate";

type Unit=Installation;
const nominal=(n:number)=>n?"Load "+n:"Nominal";
const fresh=(list:Unit[])=>list.map(u=>({path:u.path,states:u.spec.cases.map((_,i)=>"case"+i)}));

export function regional(list:Unit[]){
  const signature="14,35,9;24,35,9;14,35,24;35,14,9;14,9,35;9,19,35";
  if(list.length!==24||!list.every((u,i)=>u.path==="zone"+(1+Math.floor(i/6))+".site"+(Math.floor(i/2)%3+1)+(i%2?".beta":".alpha")
    &&u.spec.cases.map(v=>v.values.join(",")).join(";")===signature))return;
  return [
    {id:"shift",members:list.map(({path})=>({path,states:["day","day","night","night","night","night"]}))},
    ...[1,2,3,4].map(i=>({id:"district"+i,members:list.filter(t=>t.path.startsWith("zone"+i+"."))
      .map(({path})=>({path,states:["low","high","high","low","low","high"]}))}))
  ];
}

function validate(list:Unit[],next:Driver[]){
  if(next.some(d=>d.members.length<2))return "Choose at least two installations.";
  const checked=schema.safeParse(next);
  if(!checked.success)return "Use lowercase names starting with a letter. State names allow up to 24 letters, digits and underscores.";
  try{compile(list,checked.data);}
  catch(e){return e instanceof Error?e.message:"Check the condition labels.";}
}

type Modify=(next:Driver[])=>void;

function Edit({units,drivers,index,done,back}:{units:Unit[];drivers:Driver[];index:number;done:Modify;back:()=>void}){
  const existing=drivers[index];
  const [id,name]=useState(existing?.id??"");
  const [rows,edit]=useState(()=>{
    const first=units.find(v=>units.filter(x=>x.spec.cases.length===v.spec.cases.length).length>=2&&v.spec.cases.length>1);
    return fresh(units).map((m,i)=>{
      const prior=existing?.members.find(x=>x.path===m.path);
      return {...(prior??m),selected:existing?!!prior:units[i].spec.cases.length===first?.spec.cases.length};
    });
  });
  const [active,focus]=useState(()=>Math.max(0,rows.findIndex(r=>r.selected)));
  const unit=units[active],row=rows[active],states=row.states;
  function update(i:number,patch:Partial<typeof row>){edit(rows.map((r,j)=>i===j?{...r,...patch}:r));}
  const members=rows.filter(t=>t.selected).map(({path,states})=>({path,states}));
  const next=drivers.slice();
  const locked=existing?.state;
  next[index]={id,members,...(locked&&members.every(m=>m.states.includes(locked))?{state:locked}:{})};
  const issue=validate(units,next);
  return <div className="sc-edit">
    <div className="pg-line"><h3>{existing?"Edit condition":"Add condition"}</h3><Action onClick={back}>Cancel</Action></div>
    <Field label="Condition name" placeholder="shift" maxLength={64} value={id} onChange={e=>name(e.target.value)}/>
    <div className="pg-line">
      <b>Installations · {members.length} of {rows.length}</b>
      <div className="st-actions">
        <Action onClick={()=>edit(rows.map(m=>({...m,selected:m.states.length>1})))}>Select all</Action>
        <Action onClick={()=>edit(rows.map(m=>({...m,selected:false})))}>Clear</Action>
      </div>
    </div>
    <div className="sc-pick" role="group" aria-label="Installations in condition">
      {rows.map((r,i)=><label key={r.path}><Input density="compact" type="checkbox" disabled={r.states.length<2}
        aria-label={"Include "+(r.path||"root")} checked={r.selected} onChange={e=>{
          update(i,{selected:e.target.checked});
          if(e.target.checked)focus(i);
        }}/><span>{r.path||"Root"}</span></label>)}
    </div>
    <Menu label="Edit load labels for" value={String(active)} choose={n=>focus(Number(n))}
      options={units.map((u,i)=>({value:String(i),label:(u.path||"Root")+(!rows[i].selected?" · Excluded":"")}))}/>
    <small>Give each load a state. Across selected installations only matching states can occur together. Different loads may share a state.</small>
    <div className="sc-loads">
      {states.map((v,i)=><div key={i}>
        <span>{nominal(i)}</span>
        <small>{unit.spec.basis.map((b,j)=>b.path+" "+unit.spec.cases[i].values[j]+" "+prettyUnit(b.unit)).join(" · ")||"Layout "+unit.spec.cases[i].rank}</small>
        <Input density="compact" aria-label={"State for "+nominal(i)} disabled={!row.selected} maxLength={24} autoComplete="off"
          value={v} onChange={e=>update(active,{states:states.map((s,j)=>i===j?e.target.value:s)})}/>
      </div>)}
    </div>
    <div className="pg-line">
      <Action disabled={!row.selected} onClick={()=>edit(rows.map((m,i)=>m.selected&&units[i].definition===unit.definition?{...m,states:[...states]}:m))}>
        Copy to selected instances of {unit.definition}
      </Action>
      <small>{rows.filter((m,i)=>m.selected&&units[i].definition===unit.definition).length} instances</small>
    </div>
    {locked&&!next[index].state&&<small>The previous state selection will be cleared.</small>}
    <div className="pg-line">
      <small>{issue??"Recounts matching loads with the current study settings."}</small>
      <Action primary disabled={!!issue} onClick={()=>done(next)}>Apply condition</Action>
    </div>
  </div>;
}

function Trace({s}:{s:Report}){
  const [selected,choose]=useState("");
  const c=s.coupling!;
  const row=c.census.find(x=>x.path===selected)??c.census.at(-1)!;
  return <div className="sc-trace">
    <Menu label="System boundary" value={row.path||"$"} choose={v=>choose(v==="$"?"":v)}
      options={c.census.slice().reverse().map(v=>({value:v.path||"$",label:v.path||"Whole system"}))}/>
    <div className="rg-focus">
      <div className="pg-line"><span>After readings</span><b>{amount(row.before)}</b></div>
      <div className="pg-line"><span>Excluded in children</span><b>{amount(BigInt(row.removed)-BigInt(row.here))}</b></div>
      <div className="pg-line"><span>Excluded here</span><b>{amount(row.here)}</b></div>
      <div className="pg-line"><span>Matching cases</span><b>{amount(BigInt(row.before)-BigInt(row.removed))}</b></div>
      <small>{row.active.length?"Still shared outside this boundary · "+row.active.join(", "):"No condition crosses this boundary."}</small>
    </div>
  </div>;
}

function Matrix({driver}:{driver:Driver}){
  const rows=driver.members;
  const columns=Math.max(...rows.map(m=>m.states.length));
  return <div className="sc-matrix" tabIndex={0} role="region" aria-label={"Load assignments for "+driver.id}>
    <table>
      <thead><tr><th scope="col">Installation</th>{Array.from({length:columns},(_,i)=><th scope="col" key={i}>{nominal(i)}</th>)}</tr></thead>
      <tbody>{rows.map(m=><tr key={m.path}><th scope="row">{m.path||"Root"}</th>
        {Array.from({length:columns},(_,i)=><td key={i} data-match={driver.state&&m.states[i]===driver.state?"yes":undefined}>
          {m.states[i]??"—"}
        </td>)}</tr>)}</tbody>
    </table>
  </div>;
}

export function Conditions({book,s,run,play}:{book:Book;s:Report;run?:Run;play:(id:string)=>void}){
  const units=useMemo(()=>resolve(assemble(book)),[book]);
  const drivers=s.request.drivers??[];
  const [active,focus]=useState(0);
  const [editing,edit]=useState<number>();
  const [remove,confirm]=useState(false);
  const [section,choose]=useState<"Labels"|"Boundaries">("Labels");
  const selected=drivers[active];
  const preset=regional(units);
  const c=s.coupling;
  function change(next:Driver[]){
    const q={...s.request};
    delete q.trace;delete q.panel;
    if(next.length)q.drivers=next;
    else delete q.drivers;
    if(JSON.stringify(drivers)===JSON.stringify(next)){edit(undefined);return;}
    run?.(q);
  }
  if(editing!==undefined&&run)return <div className="st-block sc">
    <Edit units={units} drivers={drivers} index={editing} done={change} back={()=>edit(undefined)}/>
  </div>;
  const fixed=drivers.filter(d=>d.state);
  return <div className="st-block sc">
    <div className="pg-line">
      <h3>Shared conditions{drivers.length?" · "+drivers.length:""}</h3>
      {run&&units.length>1&&drivers.length<10&&<Action onClick={()=>edit(drivers.length)}>Add condition</Action>}
    </div>
    {units.length<2?<small>Install a second startup plan to link loads across systems.</small>:!selected||!c?<>
      <p>One event can affect several systems. Give each load a state such as day or night. A combination counts only when the states agree across the installations you choose.</p>
      {preset&&run&&<div className="rg-focus">
        <b>Regional example</b>
        <small>All 24 yards share one shift. Each district also shares a demand level across its six yards. These are illustrative conditions.</small>
        <div className="st-actions">
          <Action onClick={()=>change(preset.slice(0,1))}>Link shifts</Action>
          <Action primary onClick={()=>change(preset)}>Link shifts and districts</Action>
        </div>
      </div>}
      <small>{units.length} installations · {amount(s.root.selected)} combinations before shared conditions</small>
    </>:<>
      <div className="sc-note">
        <span>{amount(c.removed)} combinations excluded by shared conditions</span>
        <small>{amount(c.before)} after readings · {fixed.length} fixed {fixed.length===1?"state":"states"}</small>
      </div>
      {s.root.held.first&&<div className="pg-line sc-shortage">
        <b data-grade="over">{amount(s.root.held.count)} over capacity</b>
        <Action onClick={()=>play(s.root.held.first!)}>Replay shortage</Action>
      </div>}
      <div className="sc-list" role="group" aria-label="Shared conditions">
        {drivers.map((d,i)=><SurfaceButton type="button" key={d.id} aria-pressed={active===i} onClick={()=>{focus(i);confirm(false);choose("Labels");}}>
          <span>{d.id}</span><span>{d.members.length} installations</span><b>{d.state??"All states"}</b>
        </SurfaceButton>)}
      </div>
      <div className="pg-line">
        <div className="st-actions">
          <Action aria-pressed={section==="Labels"} onClick={()=>choose("Labels")}>Labels</Action>
          <Action aria-pressed={section==="Boundaries"} onClick={()=>choose("Boundaries")}>Boundaries</Action>
        </div>
        {run&&<div className="st-actions">
          <Action onClick={()=>edit(active)}>Edit condition</Action>
          <Action onClick={()=>confirm(!remove)}>Remove</Action>
        </div>}
      </div>
      {remove&&<div className="pg-line">
        <small>Remove {selected.id} from this study?</small>
        <Action onClick={()=>change(drivers.filter((_,i)=>i!==active))}>Confirm removal</Action>
      </div>}
      {section==="Labels"?<>
        {run&&<div className="sc-states">
          <b>{selected.id}</b>
          <div className="st-actions">
            {[undefined,...new Set(selected.members[0].states)].map(state=><Action key={state??"$"} aria-pressed={selected.state===state}
              disabled={selected.state===state} onClick={()=>change(drivers.map((d,i)=>i!==active?d:{id:d.id,members:d.members,...(state?{state}:{})}))}>
              {state??"All states"}
            </Action>)}
          </div>
        </div>}
        <Matrix driver={selected}/>
      </>:<Trace s={s}/>}
      <small>{c.matched} of {c.comparisons} state pairs matched · up to {c.peak} separate states held at once per group</small>
      {run&&<div className="st-actions">
        {fixed.length>0&&<Action onClick={()=>change(drivers.map(({id,members})=>({id,members})))}>Open all states</Action>}
        <Action onClick={()=>change([])}>Remove all conditions</Action>
      </div>}
    </>}
  </div>;
}
