import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {join,within} from "@/domain/studio/format";
import {prettyUnit} from "@/domain/studio/evaluate";
import type {Installation} from "@/domain/studio/modes/compile";
import type {Target} from "@/domain/studio/scale/diagnose";
import type {Report} from "@/domain/studio/scale/receipt";
import type {Request} from "@/domain/studio/scale/plan";
import {Field,Menu} from "../controls";
import type {Run} from "./inputs";
import {amount} from "./profiles";

type Probe=NonNullable<NonNullable<Request["panel"]>["probes"]>[number];
export const targetName={held:"Over capacity",local:"Local misses",unknown:"Unresolved",miss:"Local or capacity misses"};
const values=Object.entries(targetName).map(([value,label])=>({value,label}));

export function east(tolerance:number):Probe{
  return {definition:"yard",count:24,path:"east.load",tolerance,cost:3};
}

function Proposal({units,s,probes,add,close}:{
  units:Installation[];s:Report;probes:Probe[];add:(v:Probe)=>void;close:()=>void;
}){
  const options=[...new Set(units.filter(u=>u.spec.basis.length).map(u=>u.definition))];
  const [definition,pick]=useState(options[0]);
  const [scope,under]=useState("");
  const [input,field]=useState("");
  const [tolerance,error]=useState("0");
  const [cost,price]=useState("1");
  if(!options.length)return <small>No load inputs are available.</small>;
  const all=units.filter(u=>u.definition===definition);
  const scopes=[...new Set(all.flatMap(u=>u.path?u.path.split(".").map((_,i)=>u.path.split(".").slice(0,i+1).join(".")):[]))];
  const members=all.filter(u=>!scope||within(u.path,scope));
  const basis=members[0].spec.basis;
  const current=basis.find(b=>b.path===input)??basis[0];
  const {path,unit}=current;
  const overlap=members.some(u=>probes.some(p=>p.definition===definition&&p.path===path&&(!p.under||within(u.path,p.under))));
  const observed=members.some(u=>s.request.observed?.[join(u.path,path)]!==undefined);
  const ok=cost.trim()&&Number.isSafeInteger(Number(cost))&&Number(cost)>=0&&Number(cost)<=1e9&&
    tolerance.trim()&&Number.isFinite(Number(tolerance))&&Number(tolerance)>=0;
  const problem=overlap?"A trial already covers this input. Remove it or narrow the scope.":observed?"A reading already covers this input.":
    !ok?"Enter a nonnegative error and an integer cost up to one billion.":members.length>32?"Choose at most 32 installations.":undefined;
  return <div className="rg-focus">
    <div className="pg-line"><b>Trial measurement</b><Action onClick={close}>Cancel trial</Action></div>
    <div className="rgm-grid">
      <Menu label="System definition" value={definition} choose={v=>{pick(v);field("");under("");}} options={options}/>
      <Menu label="Installations" value={scope||"$"} choose={v=>under(v==="$"?"":v)}
        options={[{value:"$",label:"All copies"},...scopes.map(path=>({value:path,label:path}))]}/>
    </div>
    <Menu label="Load input" value={path} choose={field} options={basis.map(b=>({value:b.path,label:b.path+" · "+prettyUnit(b.unit)}))}/>
    <div className="rgm-grid">
      <Field type="number" min="0" label={"Error ± "+prettyUnit(unit)} value={tolerance} onChange={e=>error(e.target.value)}/>
      <Field type="number" min="0" step="1" label="Cost per copy" value={cost} onChange={e=>price(e.target.value)}/>
    </div>
    <div className="pg-line">
      <small>{problem??members.length+" eligible "+(members.length===1?"copy":"copies")}</small>
      <Action disabled={!!problem} onClick={()=>add({definition,path,count:members.length,...(scope?{under:scope}:{}),
        tolerance:Number(tolerance),cost:Number(cost)})}>Include trial</Action>
    </div>
  </div>;
}

export function Setup({units,s,run,cancel}:{units:Installation[];s:Report;run:Run;cancel?:()=>void}){
  const [outcome,choose]=useState<Target>(s.request.trace??(s.root.held.first!==undefined?"held":s.root.local.first!==undefined?"local":s.root.unknown.first!==undefined?"unknown":"held"));
  const [id,set]=useState(s.request.panel?.id??"");
  const [probes,edit]=useState<Probe[]>(s.request.panel?.probes??[]);
  const [open,toggle]=useState(false);
  const valid=!id||/^(0|[1-9][0-9]{0,24})$/.test(id)&&BigInt(id)<BigInt(s.quote.total);
  function analyze(){
    const panel={...(id?{id}:{}),...(probes.length?{probes}:{})};
    run({...s.request,trace:outcome,panel});
  }
  return <div className="rgm-stack">
    <div className="rgm-grid">
      <Menu label="Target outcome" value={outcome} options={values} choose={v=>{choose(v as Target);set("");}}/>
      <Field label="Target ID" placeholder="First match" inputMode="numeric" maxLength={25} value={id} onChange={e=>set(e.target.value)}/>
    </div>
    {!valid&&<small role="alert">Choose a whole case ID from 0 to {amount(BigInt(s.quote.total)-1n)} or leave it empty.</small>}
    <div className="pg-line">
      <b>Trial measurements · {probes.length}</b>
      {!open&&probes.length<12&&units.some(u=>u.spec.basis.length)&&<Action onClick={()=>toggle(true)}>Add trial</Action>}
    </div>
    {probes.map((p,i)=><div key={i} className="pg-line rgm-row">
      <div><b>{p.definition} · {p.path}</b>
        <small>{p.under??"All copies"} · {p.count} eligible · ±{p.tolerance} {prettyUnit(units.find(u=>u.definition===p.definition)!.spec.basis.find(b=>b.path===p.path)!.unit)} · cost {amount(p.cost)} each</small>
      </div>
      <Action aria-label={"Remove trial "+(i+1)} onClick={()=>edit(probes.filter((_,j)=>j!==i))}>Remove</Action>
    </div>)}
    {open&&<Proposal units={units} s={s} probes={probes} close={()=>toggle(false)} add={v=>{edit([...probes,v]);toggle(false);}}/>}
    <small>Choose from unmeasured inputs and installed sensors. Each trial adds candidates to the study only.</small>
    <div className="pg-line">
      <small>{s.signals.length-s.quote.observed} available sensors · {s.quote.observed} readings applied</small>
      <div className="st-actions">
        {cancel&&<Action onClick={cancel}>Cancel</Action>}
        <Action primary disabled={open||!valid} onClick={analyze}>Find measurements</Action>
      </div>
    </div>
  </div>;
}
