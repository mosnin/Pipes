"use client";

import { useMemo, useState } from "react";
import { Action, InputGroup } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Add, Dismiss } from "@/components/ui/icon";
import { assemble } from "@/domain/studio/assemble";
import { extract, freeName } from "@/domain/studio/composition";
import { decode } from "@/domain/studio/exchange";
import { portKey } from "@/domain/studio/architecture/declarations";
import { prepareSearch, sealComponent, setLibrary } from "@/domain/studio/architecture/model";
import { within, variantSchema, type Family, type Variant } from "@/domain/studio/format";
import { message, Tool, useStudio } from "./context";
import { Field, Head, Menu } from "./controls";
import { useLibrary } from "./library";

export const implementationName=(v:Variant)=>v.model.definitions.find(d=>d.id===v.model.root)?.name??v.id;
type TableProps={family:Family;active:string;select:(path:string)=>void;toggle?:(path:string,id:string)=>void;paths?:string[]};
export function LibraryTable({family,active,select,toggle,paths}:TableProps) {
  const {a}=useStudio();
  const keys=useMemo(()=>family.variants.map(v=>portKey(assemble(v.model).root)),[family.variants]);
  return <div className="arch-scroll">
    <table className="arch-library">
      <thead><tr>
        <th>Position</th>
        {family.variants.map(v=><th key={v.id} title={implementationName(v)}>{v.id}<small>{v.cost} {v.cost===1?"unit":"units"}</small></th>)}
      </tr></thead>
      <tbody>{(paths??family.slots.map(s=>s.path)).map(path=>{
        const s=a.scopes.get(path)!;
        const options=family.slots.find(v=>v.path===path)?.options??[];
        const conflict=family.slots.some(v=>path!==v.path && (within(path,v.path)||within(v.path,path)));
        const key=portKey(s);
        return <tr key={path} data-current={path===active}>
          <td>
            <SurfaceButton surface="studioDesignScope" aria-pressed={path===active} onClick={()=>select(path)}>
              <span>{s.name}</span><small>{path}</small>
            </SurfaceButton>
          </td>
          {family.variants.map((v,i)=><td key={v.id}>
            {toggle ? <label title={conflict?"A nested position is in use":keys[i]!==key?"Different port contract":implementationName(v)}>
              <Input density="compact" type="checkbox" aria-label={v.id+" at "+path}
                disabled={conflict || keys[i]!==key} checked={options.includes(v.id)} onChange={()=>toggle(path,v.id)}/>
            </label>:<span aria-label={options.includes(v.id)?"Available":"Excluded"}>{options.includes(v.id)?"✓":"–"}</span>}
          </td>)}
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

export function AlternativeLibrary({close}:{close:()=>void}) {
  const {a,session,update}=useStudio();
  const library=useLibrary(session);
  const [family,set]=useState<Family>(()=>structuredClone(a.book.family??{variants:[],slots:[]}));
  const [source,choose]=useState("mount");
  const [active,select]=useState(family.slots[0]?.path??[...a.scopes.keys()][1]??"");
  const [id,name]=useState(()=>freeName("option",family.variants.map(v=>v.id)));
  const [fee,cost]=useState("1");
  const [busy,waiting]=useState(false);
  const [error,report]=useState("");
  const [filter,query]=useState("");
  const [page,go]=useState(0);
  const [text,edit]=useState("");
  const [raw,paste]=useState<string>();
  const scopes=[...a.scopes.values()].slice(1);
  const matching=scopes.filter(s=>[s.path,s.name,s.definition.name].join(" ").toLowerCase().includes(filter.toLowerCase()));
  const modify=(fn:(v:Family)=>void)=>{
    const next=structuredClone(family);fn(next);set(next);report("");
  };
  function toggle(path:string,key:string) {
    select(path);
    modify(f=>{
      const slot=f.slots.find(s=>s.path===path);
      if(!slot) f.slots.push({path,options:[key]});
      else if(!slot.options.includes(key)) slot.options.push(key);
      else slot.options=slot.options.filter(v=>v!==key);
      f.slots=f.slots.filter(s=>s.options.length>0);
    });
  }
  async function insert() {
    if(busy)return;
    waiting(true);report("");
    try {
      if(!id || family.variants.some(v=>v.id===id)) throw Error("Pick a new identifier for this implementation.");
      const model=source==="mount"?extract(a,active):source==="json"?decode(text):(await library.get(source)).book;
      const next=variantSchema.parse({model:sealComponent(model),id,cost:fee?Number(fee):null});
      const out={...family,variants:[...family.variants,next]};
      setLibrary(a,out);
      set(out);
      name(freeName("option",out.variants.map(v=>v.id)));
      edit("");
    } catch(e) {report(message(e));}
    finally {waiting(false);}
  }
  function apply() {
    try {
      const input:Family=raw===undefined?family:JSON.parse(raw);
      const next=setLibrary(a,input);
      if(next.family?.slots.length) prepareSearch(assemble(next),[]);
      if(update(()=>next,"Implementation library saved in the draft.","Architecture","")) close();
    } catch(e) {report(message(e));}
  }
  return <div className="arch">
    <Head title="Implementation library" detail="Check each alternative at the positions where it can be installed. Incompatible ports and overlapping positions are disabled.">
      <Action onClick={close}>Cancel</Action>
      <Action onClick={()=>paste(raw===undefined?JSON.stringify(family,null,2):undefined)}>{raw===undefined?"Edit library JSON":"Discard JSON"}</Action>
      <Action disabled={busy} primary onClick={apply}>Apply library</Action>
    </Head>
    {error && <p className="arch-error" role="alert" ref={s=>{s?.scrollIntoView({block:"nearest"});}}>{error}</p>}
    {raw!==undefined?<div className="st-block">
      <InputGroup label="Variants and slots"><Textarea density="compact" rows={24} value={raw} aria-label="Implementation library JSON" onChange={e=>paste(e.target.value)}/></InputGroup>
    </div>:<div className="st-two arch-grid">
      <div>
        <div className="st-block st-list">
          <div className="st-strip"><h3>Available positions</h3><small>{family.slots.length} assigned · {scopes.length} total</small></div>
          <Field label="Filter positions" placeholder="Component or path" value={filter} onChange={e=>{query(e.target.value);go(0);}}/>
          <LibraryTable family={family} paths={matching.slice(page,page+20).map(s=>s.path)}
            active={active} select={select} toggle={toggle}/>
          {matching.length>20 && <div className="st-actions">
            <Action disabled={page===0} onClick={()=>go(page-20)}>Previous</Action><small>{page+1}–{Math.min(page+20,matching.length)}</small>
            <Action disabled={page+20>=matching.length} onClick={()=>go(page+20)}>Next</Action>
          </div>}
          {!matching.length && <small>No matching subsystems.</small>}
          {active && <p>{active} · {a.scopes.get(active)?.ports.map(p=>p.id+" ("+p.kind+", "+(p.unit??"no unit")+")").join(" · ")||"No ports"}</p>}
        </div>
        <div className="st-block st-list">
          <h3>Alternatives</h3>
          {family.variants.map(v=><div key={v.id} className="arch-item">
            <div>{implementationName(v)}<small>{v.id} · {v.model.definitions.length} definitions</small></div>
            <Field label={"Cost for "+v.id} type="number" step={1} min={0} value={Number.isFinite(v.cost)?v.cost:""} onChange={e=>modify(f=>{
              f.variants.find(x=>x.id===v.id)!.cost=e.target.valueAsNumber;
            })}/>
            <Tool title={"Remove "+v.id} onClick={()=>modify(f=>{
              f.variants=f.variants.filter(x=>x.id!==v.id);
              for(const s of f.slots) s.options=s.options.filter(k=>k!==v.id);
              f.slots=f.slots.filter(s=>s.options.length);
            })}><Dismiss/></Tool>
          </div>)}
          {!family.variants.length && <p>Add an alternative to start comparing components.</p>}
        </div>
      </div>
      <aside className="st-block st-list">
        <h3>Add an alternative</h3>
        <Menu label="Component source" value={source} choose={choose}
          options={[{value:"mount",label:"Mounted subsystem"},{value:"json",label:"System JSON"},
            ...library.entries.map(v=>({value:v.id,label:v.name+" · "+v.id.slice(0,11)}))]}/>
        {source==="mount" && <Menu label="Mounted subsystem" value={active} choose={select}
          options={scopes.map(s=>({value:s.path,label:s.path+" · "+s.name}))}/>}
        {source==="json" && <InputGroup label="Paste system file">
          <Textarea rows={8} density="compact" aria-label="Component JSON" value={text} onChange={e=>edit(e.target.value)}/>
        </InputGroup>}
        <Field label="Implementation ID" value={id} maxLength={64} onChange={e=>name(e.target.value)}/>
        <Field label="Cost per installation" type="number" min={0} step={1} value={fee} onChange={e=>cost(e.target.value)}/>
        <Action disabled={busy || family.variants.length>=16 || source==="mount" && !active} onClick={()=>void insert()}><Add/>Add alternative</Action>
        <small>Each import copies a fixed component snapshot. Source scenarios and other design libraries stay with the original. The host supplies time, operating conditions and resource limits.</small>
      </aside>
    </div>}
  </div>;
}
