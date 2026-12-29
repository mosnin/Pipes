"use client";

import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import type {Causes, CauseStudy, Mode} from "@/domain/studio/separation/causes";
import type {Event} from "@/domain/studio/separation/minimize";
import {Action} from "../../cloud/ui";
import {EditCause} from "./edit";
import type {Panel} from "./selection";

export type Lab={
  c:CauseStudy; optionsKey?:Causes; apply:(options:Causes,event?:number)=>boolean;
  panel:Panel; visit:(view:Panel)=>void; mode:(basis:Mode)=>void;
  protect:()=>void; point:(wire?:number)=>void; preview:()=>void; cancel?:()=>void;
};
const notes={
  source:"One event removes a quantity’s outgoing wires at this address.",
  definition:"One event removes outgoing wires of the same quantity in every copy of its definition.",
  system:"One event removes outgoing wires of all quantities directly owned by the same installed system.",
  custom:"Each event removes its assigned wires. Costs add once per event. A wire can belong to several events."
};
const proof={
  empty:"The selected endpoints are already disconnected.",
  packing:"The path charges and the cut cost agree.",
  search:"The search ruled out every cheaper cut.",
  range:"The minimum lies between these bounds. The upper bound is a tested cut.",
  survivor:"A route survives every listed event together. Other causes may still break it."
};

export function CauseInspector({c,optionsKey,panel,visit,apply,point,preview,cancel,mode,protect:openPlan}:Lab){
  const {summary:s,result:r,groups,options}=c;
  const [draft,update]=useState<{id:number|"add";optionsKey?:Causes}>();
  const editing=draft&&draft.optionsKey===optionsKey?draft.id:undefined;
  function edit(id?:number|"add"){update(id===undefined?undefined:{id,optionsKey});}
  const [limit,more]=useState(12);
  const selected=panel.event;
  const focus=selected===undefined?undefined:groups[selected];
  const custom=s.mode==="custom";
  function finish(event?:Event){
    if(!event){edit(undefined);return;}
    const list=groups.slice();
    const id=typeof editing==="number"?editing:list.length;
    list[id]=event;
    if(apply({...options,events:list},id))edit(undefined);
  }
  function remove(id:number){
    apply({...options,events:groups.filter((_,i)=>i!==id),
      excluded:options.excluded.filter(i=>i!==id).map(i=>i>id?i-1:i)});
  }
  function protect(ids:number[]){
    const next=new Set(options.excluded);
    for(const id of ids)if(!next.delete(id))next.add(id);
    apply({...options,excluded:[...next].sort((a,b)=>a-b)});
  }
  const trace=panel.charge===undefined?undefined:r.charges[panel.charge];
  const ranks=focus?focus.wires:trace?.path??(r.survivor.length?r.survivor:r.removed);
  const cost=s.status==="bounded"?s.lower+"–"+s.upper:s.upper??"No cut";
  return <div className="cx-lab">
    <label className="cx-field">Failure model
      <select className="rx-select" value={s.mode} disabled={editing!==undefined} onChange={e=>mode(e.target.value as Mode)}>
        <option value="source">Installed quantity</option><option value="definition">Shared definition</option>
        <option value="system">Installed system</option><option value="custom">Custom events</option>
      </select>
    </label>
    {editing!==undefined?<EditCause c={c} id={editing==="add"?undefined:editing} finish={finish}/>:<>
      {focus&&selected!==undefined&&<div className="cx-item">
        <strong>{focus.name}</strong>
        <small>Cost {focus.cost} · {c.used[selected]} charged · {c.events[selected].wires.length} active</small>
        <div className="sx-actions">
          <Action onClick={()=>protect([selected])}>{c.excluded.has(selected)?"Include event":"Exclude event"}</Action>
          {custom&&<>
            <Action onClick={()=>edit(selected)}>Edit event</Action>
            <Action onClick={()=>remove(selected)}>Remove event</Action>
          </>}
        </div>
      </div>}
      <p>{notes[s.mode]}</p>
      <div className="cx-result" data-status={s.status}>
        <div className="sx-row"><strong>{s.status==="bounded"?"Cost range":s.status==="immune"?"Surviving path":"Minimum cost"}</strong>
          <b data-cause-cost={cost}>{cost}</b></div>
        <span>{s.eligible} eligible · {s.excluded} excluded · {s.uncovered} uncovered {s.uncovered===1?"wire":"wires"}</span>
        <p>{proof[s.proof]}</p>
        {s.status==="optimal"&&s.chosen===1&&s.disjoint>1&&<p className="rx-warn">One cause can break {s.disjoint===2?"both":"all "+s.disjoint} wire-disjoint paths.</p>}
      </div>
      <Action onClick={openPlan}>Plan protection →</Action>
      {cancel&&<Action onClick={cancel}>Undo rehearsal</Action>}
      <div className="sx-actions">
        {s.chosen>0&&<Action primary onClick={preview}>Rehearse cut</Action>}
        {s.chosen>0&&<Action onClick={()=>protect(r.selected)}>Exclude cut events</Action>}
        {s.excluded>0&&<Action onClick={()=>apply({...options,excluded:[]})}>Clear exclusions</Action>}
        {custom&&<Action disabled={groups.length>=192} onClick={()=>edit("add")}>Add event</Action>}
      </div>
      {s.chosen>0&&<div>
        <div className="sx-row"><strong>{s.status==="optimal"?"Minimum cut":"Best cut found"}</strong>
          <small>{s.chosen} {s.chosen===1?"event":"events"} · {s.affected} {s.affected===1?"wire":"wires"}</small></div>
        {r.selected.slice(0,limit).map(i=><SurfaceButton key={i} className="rx-case" aria-pressed={selected===i}
          onClick={()=>visit({tab:"causes",event:selected===i?undefined:i})}>
          <strong>{groups[i].name}</strong>
          <small>Cost {groups[i].cost} · {c.events[i].wires.length} active · Charge {c.used[i]}</small>
        </SurfaceButton>)}
        {r.selected.length>limit&&<Action onClick={()=>more(limit+24)}>More events</Action>}
      </div>}
      {groups.length>0&&<label className="cx-field">Inspect event
        <select aria-label="Inspect event" className="rx-select" value={selected??""} onChange={e=>{
          visit({tab:"causes",event:e.target.value===""?undefined:Number(e.target.value)});
        }}><option value="">Show result</option>
          {groups.map((g,id)=><option key={id} value={id}>{g.name}{c.excluded.has(id)?" · excluded":""}</option>)}
        </select>
      </label>}
      {s.charges>0&&<label className="cx-field">Path charges · {s.packed} {s.packed===1?"unit":"units"}
        <select aria-label="Show charged path" className="rx-select" value={panel.charge??""}
          onChange={e=>visit({tab:"causes",charge:e.target.value===""?undefined:Number(e.target.value)})}>
          <option value="">Show cut</option>
          {r.charges.map(({path,weight},i)=><option key={i} value={i}>Path {i+1} · {weight} {weight===1?"unit":"units"} · {path.length} {path.length===1?"wire":"wires"}</option>)}
        </select>
      </label>}
      {ranks.length>0&&<div>
        <strong>{focus?"Assigned wires":trace?"Charged path":r.survivor.length?"Surviving path":"Affected wires"}</strong>
        {ranks.slice(0,limit).map(rank=>{
          const edge=c.r.byRank.get(rank)!;
          return <SurfaceButton key={rank} className="rx-case" onMouseEnter={()=>point(rank)} onMouseLeave={()=>point()}
            onFocus={()=>point(rank)} onBlur={()=>point()} onClick={()=>visit({tab:"wires",group:"all",rank})}>
            <small>{rank} · {edge.wire.kind}{c.r.omit.has(rank)?" · omitted":""}</small>
            <strong>{edge.wire.source} → {edge.wire.target}</strong>
          </SurfaceButton>;
        })}
        {ranks.length>limit&&<Action onClick={()=>more(limit+24)}>More wires</Action>}
      </div>}
      <details>
        <summary>Evidence · {s.probes} {s.probes===1?"probe":"probes"} · {s.branches} {s.branches===1?"branch":"branches"}</summary>
        <p>Each probe looks for a route after a set of losses. Each path charges every cause touching it once. No event can be charged above its cost. The total charge is a lower bound.</p>
        <label className="cx-field">Search limit
          <select className="rx-select" value={options.probes} onChange={e=>apply({...options,probes:Number(e.target.value)})}>
            {[...new Set([2,16,128,512,4096,options.probes])].sort((a,b)=>a-b).map(v=><option key={v} value={v}>{v} probes</option>)}
          </select>
        </label>
        <small>Up to {s.budget} probes for this graph. Costs are relative units, independent of likelihood.</small>
      </details>
    </>}
  </div>;
}
