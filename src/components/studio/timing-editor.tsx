"use client";

import { useState } from "react";
import { Action, InputGroup } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { occurrences } from "@/domain/studio/composition";
import { editDefinition, type Edit } from "@/domain/studio/editing";
import { contractSchema, fail, join, unprefix, within, type TimingContract, type TimingRow } from "@/domain/studio/format";
import { unitOf } from "@/domain/studio/evaluate";
import { resolveContract, type Program, type SignalRow } from "@/domain/studio/temporal/resolve";
import { Field, Menu, toggleList, useChoices } from "./controls";
import { message, useStudio } from "./context";
import { formula } from "./timing-chart";

type Operator = TimingRow["op"];
const operators:Record<Operator,string> = {
  lte:"At most (≤)", gte:"At least (≥)", not:"Not", rise:"Becomes true", always:"Always", eventually:"Eventually",
  and:"Both", or:"Either", implies:"If … then", until:"Until"
};
function available(ids:string[],id:string) {
  let key=id;
  for (let n=2;ids.includes(key);n++) key=id+"_"+n;
  return key;
}
function refer(row:TimingRow, from:string, to:string):TimingRow {
  const replace=(id:string)=>id===from ? to : id;
  if ("path" in row) return row;
  if ("input" in row) return {...row,input:replace(row.input)};
  return {...row,left:replace(row.left),right:replace(row.right)};
}

type Props={current?:Program;done:()=>void};
export function ContractEditor({current,done}:Props) {
  const {a,scope,active}=useStudio();
  const {scopes,vars}=useChoices();
  const [path,select]=useState(current?.scope ?? scope.path);
  const context=a.scopes.get(path)!;
  const variables=vars.filter(x=>within(x.value,path));
  const first=variables.find(x=>x.value===active)?.value ?? variables[0]?.value;
  const id=available((context.definition.contracts??[]).map(x=>x.id),"target");
  const seed:TimingContract={
    id, name:"Operating limit",timeUnit:a.book.time.unit, rows:first ? [
      {id:"limit",op:"lte",path:unprefix(first,path),unit:unitOf(a,first),limit:0,scale:1},
      {id:"throughout",op:"always",input:"limit",from:0,to:a.book.time.stop-a.book.time.start}
    ] : []
  };
  return <div className="st-block st-list tt-editor">
    <div className="st-strip"><h3>{current ? "Edit contract" : "New contract"}</h3><Action onClick={done}>Cancel</Action></div>
    <Menu label="Owning system" value={path} choose={select} options={scopes} disabled={!!current}/>
    {!first ? <p>Choose a system with a measurable signal.</p> :
      <Draft key={path} current={current} done={done} path={path} variables={variables}
        initial={current?.contract ?? seed} seed={seed}/>}
  </div>;
}

function Draft({current,done,path,initial,seed,variables}:Props & {
  path:string;initial:TimingContract; seed:TimingContract;variables:{value:string;label:string}[];
}) {
  const {a,update,focusTiming}=useStudio();
  const def=a.scopes.get(path)!.definition;
  const count=occurrences(a,def.id).length;
  const [scope,setScope]=useState<"This instance"|"All instances">("This instance");
  const [draft,put]=useState(initial);
  const [selection,pick]=useState(0);
  const [json,edit]=useState<string>();
  const [problem,show]=useState("");
  const [confirm,ask]=useState(false);
  const rows=draft.rows, row=rows[selection];
  const seedRow=seed.rows[0] as SignalRow;
  const earlier=rows.slice(0,selection).map(x=>x.id);
  const span=a.book.time.stop-a.book.time.start;
  const interval={from:0,to:span};
  function parsed() {
    if (json!==undefined && json.length>65536) fail("Use up to 64 KiB of contract JSON.");
    const result=contractSchema.safeParse(json===undefined ? draft : JSON.parse(json));
    if (!result.success) {
      const issue=result.error.issues[0];
      return fail(issue.path.join(".")+" · "+issue.message);
    }
    return result.data;
  }
  function commit(remove=false) {
    try {
      const changes:Edit[]=[];
      const local=count>1 && scope==="This instance";
      if (remove && current) changes.push({op:"uncheck",id:current.contract.id});
      else {
        const value=parsed();
        if (value.id!==current?.contract.id && def.contracts?.some(x=>x.id===value.id))
          fail("This contract ID is already in use.");
        resolveContract(a,path,value);
        if (current && current.contract.id!==value.id) changes.push({op:"uncheck",id:current.contract.id});
        changes.push({op:"contract",value});
      }
      const next=editDefinition(a,path,changes,local);
      if (update(()=>next,remove ? "Removed timing contract" : "Updated timing contract","Timing")) {
        const last=changes.at(-1);
        focusTiming(last?.op==="contract" ? join(path,last.value.id) : "");
        done();
      }
    } catch(e) { show(message(e)); }
  }
  function set(value:TimingRow) {
    put({...draft,rows:rows.map((r,i)=>i===selection ? value :
      i>selection && row.id!==value.id && !earlier.includes(row.id) ? refer(r,row.id,value.id) : r)});
  }
  function change(op:Operator) {
    const id=row.id;
    const input="input" in row ? row.input : earlier.at(-1) ?? "";
    const pair="left" in row ? {left:row.left,right:row.right} : {left:earlier.at(-2) ?? input,right:input};
    const range="from" in row ? {from:row.from,to:row.to} : interval;
    switch (op) {
      case "lte": case "gte": return set({...("path" in row ? row : seedRow),id,op});
      case "not": case "rise": return set({id,op,input});
      case "always": case "eventually": return set({id,op,input,...range});
      case "until": return set({id,op,...pair,...range});
      default: return set({id,op,...pair});
    }
  }
  function move(delta:number) {
    const copy=rows.slice(), i=selection+delta;
    copy.splice(i,0,...copy.splice(selection,1));
    put({...draft,rows:copy}); pick(i);
  }
  function add(signal:boolean) {
    const copy=rows.slice();
    const id=available(rows.map(r=>r.id),signal ? "signal" : "rule");
    const next:TimingRow=signal ? {...seedRow,id} : {id,op:"always",input:row.id,...interval};
    copy.splice(selection+1,0,next);
    if (!signal) for(let i=selection+2;i<copy.length;i++) copy[i]=refer(copy[i],row.id,id);
    put({...draft,rows:copy}); pick(selection+1);
  }
  function template(response:boolean) {
    const other=variables.find(v=>v.value!==join(path,seedRow.path))?.value ?? variables[0].value;
    const to=Math.max(1,Math.floor(span/(5*a.book.time.dt)))*a.book.time.dt;
    put(response ? {...seed,name:"Response deadline",rows:[
      {...seedRow,id:"high",op:"gte",limit:1},
      {id:"trigger",op:"rise",input:"high"},
      {...seedRow,id:"recovered",path:unprefix(other,path),unit:unitOf(a,other)},
      {id:"prompt",op:"eventually",input:"recovered",from:0,to},
      {id:"each",op:"implies",left:"trigger",right:"prompt"},
      {id:"all_events",op:"always",input:"each",from:0,to:Math.max(0,span-to)}
    ]} : seed);
    pick(0);show("");
  }
  return <>
    <div className="st-strip">
      {toggleList(["Rows","JSON"] as const,json===undefined?"Rows":"JSON",mode=>{
        try {
          if (mode==="JSON" && json===undefined) edit(JSON.stringify(draft,null,2));
          if (mode==="Rows" && json!==undefined) { put(parsed()); pick(0); edit(undefined); }
          show("");
        } catch(e) { show(message(e)); }
      },"Contract format")}
      {count>1 && toggleList(["This instance","All instances"] as const,scope,setScope,"Change scope")}
    </div>
    {count>1 && <p>{scope==="This instance" ? "Create a private definition for "+path+"." :
      "Update all "+count+" instances of "+def.name+"."}</p>}
    {json!==undefined ? <InputGroup label="Timing contract JSON"><Textarea density="compact" rows={21}
      aria-label="Timing contract JSON" value={json} spellCheck={false} onChange={e=>edit(e.currentTarget.value)}/></InputGroup> : <>
      {!current && <div className="st-actions">
        <Action onClick={()=>template(false)}>Limit template</Action>
        <Action onClick={()=>template(true)}>Response template</Action>
      </div>}
      <div className="st-halves">
        <Field label="Contract name" value={draft.name} maxLength={120} onChange={e=>put({...draft,name:e.target.value})}/>
        <Field label="Contract ID" value={draft.id} maxLength={64} onChange={e=>put({...draft,id:e.target.value})}/>
      </div>
      <div className="tt-rows">
        <div>
          {rows.map((r,i)=><SurfaceButton key={i} aria-pressed={i===selection} onClick={()=>pick(i)}
            aria-label={"Edit row "+(i+1)+" "+r.id}>
            <span>{i+1}</span><span>{r.id || "Unnamed row"}<small>{formula(r)}</small></span>
          </SurfaceButton>)}
          <p>The last row decides the result. Each row can use earlier rows. Times are relative to the sample being checked.</p>
        </div>
        <div key={selection} className="st-list">
          <div className="st-strip"><h3>Row {selection+1}</h3><div className="st-actions">
            <Action disabled={selection===0} onClick={()=>move(-1)}>Up</Action>
            <Action disabled={selection===rows.length-1} onClick={()=>move(1)}>Down</Action>
            <Action disabled={rows.length===1} onClick={()=>{
              put({...draft,rows:rows.filter((_,i)=>i!==selection)}); pick(Math.max(0,selection-1));
            }}>Remove row</Action>
          </div></div>
          <div className="st-halves">
            <Field label="Row ID" maxLength={64} value={row.id} onChange={e=>set({...row,id:e.target.value})}/>
            <Menu label="Operator" value={row.op} choose={op=>change(op as Operator)}
              options={Object.entries(operators).map(([value,label])=>({value,label,
                disabled:selection===0 && value!=="gte" && value!=="lte"}))}/>
          </div>
          {"path" in row && <>
            <Menu label="Signal" options={variables} value={join(path,row.path)}
              choose={key=>set({...row,path:unprefix(key,path),unit:unitOf(a,key)})}/>
            <div className="st-halves">
              <Numeric label="Limit" value={row.limit} unit={row.unit} change={limit=>set({...row,limit})}/>
              <Numeric label="Scale" unit={row.unit} value={row.scale} change={scale=>set({...row,scale})}/>
            </div>
            <p>Margins are divided by scale so conditions with different units can be compared.</p>
          </>}
          {"input" in row && <Menu label="Operand" value={row.input} options={earlier} choose={input=>set({...row,input})}/>}
          {"left" in row && <div className="st-halves">
            <Menu label={row.op==="implies"?"If":row.op==="until"?"Hold":"Left"} value={row.left} options={earlier} choose={left=>set({...row,left})}/>
            <Menu label={row.op==="implies"?"Then":row.op==="until"?"Until":"Right"} value={row.right} options={earlier} choose={right=>set({...row,right})}/>
          </div>}
          {"from" in row && <div className="st-halves">
            <Numeric label="From" unit={draft.timeUnit} value={row.from} change={from=>set({...row,from})}/>
            <Numeric label="Through" unit={draft.timeUnit} value={row.to} change={to=>set({...row,to})}/>
          </div>}
          <div className="st-actions">
            <Action disabled={rows.length>=40} onClick={()=>add(true)}>Insert signal</Action>
            <Action disabled={rows.length>=40} onClick={()=>add(false)}>Wrap in rule</Action>
          </div>
        </div>
      </div>
    </>}
    {problem && <p role="alert">{problem}</p>}
    <div className="st-actions">
      <Action primary onClick={()=>commit()}>Save contract</Action>
      {current && <Action danger={confirm} onClick={()=>confirm ? commit(true) : ask(true)}>
        {confirm ? "Confirm removal" : "Remove contract"}
      </Action>}
      {confirm && <Action onClick={()=>ask(false)}>Keep contract</Action>}
    </div>
  </>;
}
function Numeric({label,value,unit,change}:{label:string;value:number;unit:string;change:(value:number)=>void}) {
  return <Field label={label} type="number" help={unit||"Unitless"} value={Number.isNaN(value) ? "" : value}
    onChange={e=>change(e.target.valueAsNumber)}/>;
}
