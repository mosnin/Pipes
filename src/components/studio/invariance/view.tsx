"use client";
import {useRef,useState} from "react";
import {Input} from "@/components/ui/input";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import {Action,canEdit} from "@/components/cloud/ui";
import {bytes} from "@/domain/studio/invariance/record";
import {declared} from "@/domain/studio/invariance/declarations";
import type {Check} from "@/domain/studio/invariance/solve";
import {useStudio} from "../context";
import {Head,Menu,toggleList,saveFile} from "../controls";
import {CheckTabs} from "../checks";
import {useLimits} from "./use-limits";
import type {Query,Ready} from "./worker";
import {fraction,caption,kind,side,unit} from "./display";
import {RangeChart,ChecksTable,Witness,Challenge} from "./chart";
import {LimitsEditor} from "./editor";
import "./limits.css";

type Run=(q:Query)=>void;
const views=["Range","Checks","Replay","Sources"] as const;
type View=typeof views[number];
export function OperatingLimits(){
  const {a}=useStudio();
  const [exact,setExact]=useState(false);
  return <Study key={JSON.stringify(a.book)} {...{exact,setExact}}/>;
}
function Study({exact,setExact}:{exact:boolean;setExact:(v:boolean)=>void}){
  const {a,change}=useStudio();
  const {data,issue,busy,run,warn}=useLimits();
  const [editor,edit]=useState(false);
  const {guest}=useCloud();
  const {role}=useShell();
  const allowed=guest||canEdit(role);
  const file=useRef<HTMLInputElement>(null);
  const [view,select]=useState<View>("Range");
  const [id,choose]=useState<string>();
  const layout=useRef<HTMLDivElement>(null);
  const focus=(target:string)=>{
    requestAnimationFrame(()=>{
      const l=layout.current;
      if(!l)return;
      if(l.clientWidth>775&&target!==".iv-picker button")return;
      const element=l.querySelector<HTMLElement>(target)??l.querySelector<HTMLElement>(".iv-select");
      element?.focus({preventScroll:true});
      element?.scrollIntoView({block:"start"});
    });
  };
  const pick=(next:string)=>{choose(next);focus(".iv-heading");};
  const replay=()=>{select("Replay");focus(".iv-picker button");};
  if(editor)return <div className="st-scroll iv">
    <CheckTabs/>
    <LimitsEditor close={()=>edit(false)}/>
  </div>;
  const r=data?.result,s=r?.window;
  const active=view==="Range"&&!s?"Checks":view;
  const row=r?.rows.find(q=>q.id===id)??r?.rows.find(t=>t.worst.margin.n<0n)
    ??r?.rows.find(t=>s?.upper.includes(t.id)||s?.lower.includes(t.id))??r?.rows[0];
  return <div className="st-scroll iv" aria-busy={busy}>
    <CheckTabs/>
    <Head title="Operating limits" detail={data?"Continuous model · "+r!.spec.stocks.length+" stocks · "+r!.spec.inputs.length+" varying inputs":"Check all permitted starting states and input ranges."}>
      {s&&!s.possible&&<Action disabled={busy} onClick={()=>change("Adaptive")}>Try measurements</Action>}
      {data&&<Action disabled={busy} onClick={()=>saveFile("operating-"+data.file.expected.slice(3,11)+".json",JSON.stringify(data.file,null,2))}>Export check</Action>}
      <input hidden type="file" ref={file} accept="application/json,.json" aria-label="Operating check file" onChange={async e=>{
        const f=e.target.files?.[0];e.target.value="";
        if(!f)return;
        if(f.size>bytes)return warn("Choose a replay file up to 512 KiB.");
        try{run({kind:"restore",text:await f.text()});}catch{warn("Could not read this check.");}
      }}/>
      {declared(a)&&<Action disabled={busy} onClick={()=>file.current?.click()}>Open check</Action>}
      {allowed&&<Action primary={!data} disabled={busy} onClick={()=>edit(true)}>Edit limits</Action>}
    </Head>
    {issue&&<p className="iv-warning" role="alert">{issue}</p>}
    {busy&&<p className="iv-note" role="status">Checking the declared ranges…</p>}
    {!data||!r||!row?(!busy&&<div className="iv-note">
      <p>Set lower and upper limits on each stock. Use local addresses to keep assumptions with a reusable component. Test one shared setting to find the interval that satisfies every limit.</p>
      <div className="st-actions"><Action onClick={()=>change("Source")}>Review source</Action>
        <a href="https://docs.admetos.si/pipes/lab#/studio?example=thermal&view=invariance" target="_blank" rel="noopener noreferrer">Open cooling example</a></div>
    </div>):<>
      <dl className="iv-facts" aria-live="polite">
        <div data-bad={r.status==="outside"}><dt>Declared limits</dt><dd>{r.status==="outside"?"Outside":"Within"}</dd></div>
        <div><dt>Checks passed</dt><dd>{r.rows.length-r.failures.length} / {r.rows.length}</dd></div>
        {s?<div><dt>Shared range</dt><dd>{s.possible?fraction(s.lo,exact)+" – "+fraction(s.hi,exact):"No overlap"}</dd></div>:
          <div><dt>Stocks stay inside</dt><dd>{r.invariant?"Yes":"No"}</dd></div>}
        <div><dt>Nominal readings passed</dt><dd>{data.nominal?data.nominal.passed+" / "+data.nominal.total:"No results"}</dd></div>
      </dl>
      <div className="iv-nav">
        {toggleList(s?views:views.slice(1),active,select,"Operating limits views")}
        <Action aria-pressed={exact} onClick={()=>setExact(!exact)}>{exact?"Decimals":"Fractions"}</Action>
      </div>
      <div className="iv-layout" ref={layout}>
        <div>
          {active==="Range"&&s&&<RangeChart {...{r,row,exact,pick}}/>}
          {active==="Checks"&&<ChecksTable {...{r,row,exact,pick}}/>}
          {active==="Replay"&&<>
            <div className="iv-picker"><Menu label="Check to replay" value={row.id} choose={choose}
              options={r.rows.map(v=>({value:v.id,label:v.path+" · "+kind(v)+" · "+side(v)}))}/></div>
            <Challenge r={r} row={row}/>
          </>}
          {active==="Sources"&&<Sources data={data}/>}
        </div>
        <div className="iv-side">
          {s&&<Setting key={data.file.expected} {...{r,run,busy,allowed,expected:data.file.expected,exact}}/>}
          {active!=="Sources"&&<>
            <div className="st-strip iv-heading" tabIndex={-1}><h3>{caption(r,row)}</h3>
              {active!=="Replay"&&<Action onClick={replay}>Replay case</Action>}</div>
            {(active==="Range"||active==="Checks")&&<div className="iv-return"><Action onClick={()=>focus('.iv-select[aria-pressed="true"]')}>Back to {active.toLowerCase()}</Action></div>}
            <Witness {...{r,row,exact}}/>
          </>}
          <Step r={r} exact={exact}/>
        </div>
      </div>
    </>}
  </div>;
}

function Setting({r,busy,run,allowed,expected,exact}:{r:Check;busy:boolean;run:Run;allowed:boolean;expected:string;exact:boolean}){
  const {a}=useStudio();
  const s=r.window!,q=r.axes.find(t=>t.path===s.path)!;
  const current=a.controls.get(s.path)!;
  const checked=r.spec.settings[s.path]??current;
  const suggested=s.chosen?.approx();
  const [text,write]=useState(String(checked));
  const value=Number(text),changed=checked!==current;
  const spec=r.spec.tune!;
  const ok=text.trim()&&Number.isFinite(value)&&value>=spec.lo&&value<=spec.hi;
  const canApply=!!ok&&r.status==="holds"&&changed&&checked===value;
  return <section className="iv-setting" aria-label="Shared setting">
    <div className="st-strip"><h3>{q.name}</h3><span>{changed?"Trial":"Installed"} · {fraction(s.x,exact)}</span></div>
    <form className="iv-form" onSubmit={e=>{e.preventDefault();if(ok&&!busy)run({kind:"check",value});}}>
      <label className="cloud-field"><span>Trial setting</span>
        <Input density="compact" aria-label="Trial setting" type="number" step="any" min={spec.lo} max={spec.hi} value={text} onChange={e=>write(e.target.value)}/></label>
      <Action type="submit" primary={checked!==value} disabled={busy||!ok||value===checked}>Check</Action>
    </form>
    <div className="iv-buttons">
      {suggested!==undefined&&suggested!==checked&&<Action disabled={busy} primary={r.status==="outside"} onClick={()=>run({kind:"check",value:suggested})}>Test {suggested}</Action>}
      {changed&&<Action disabled={busy} onClick={()=>run({kind:"check"})}>Installed · {current}</Action>}
      {changed&&allowed&&<Action disabled={!canApply||busy} primary onClick={()=>run({kind:"draft",expected,value:checked})}>Apply to draft</Action>}
    </div>
    {!ok&&<p className="iv-warning">Enter a setting from {spec.lo} to {spec.hi}.</p>}
    {s.possible&&!s.chosen&&<p className="iv-warning">No decimal candidate was selected. Check the exact endpoints before adjusting the design.</p>}
    {changed&&<p className="iv-note">The installed model is unchanged. Apply a passing setting to a draft before saving a version.</p>}
  </section>;
}

function Sources({data}:{data:Ready}){
  const [n,show]=useState(24);
  const {declarations, file, result:r}=data;
  return <section className="iv-sources">
    <div className="st-strip"><h3>Mounted requirements</h3><small>{declarations.length} declarations</small></div>
    {declarations.slice(0,n).map(t=><div className="iv-cell" key={t.owner+"|"+t.source+"|"+t.set}>
      <span>{t.source}<small>{t.definition} · {t.connected?"Connected input":t.set==="tune"?"Setting":t.set}{t.path!==t.source?" · shared at "+t.path:""}</small></span>
      <span>{t.lo} – {t.hi} {unit(r.axes.find(s=>s.path===t.path)?.unit??"")}</span>
    </div>)}
    {declarations.length>n&&<div className="st-strip"><Action onClick={()=>show(n+24)}>More requirements</Action></div>}
    <div className="iv-caption">Version and result</div>
    <p className="iv-note">{file.source}<br/>{file.expected}</p>
    <p className="iv-note">The result covers the declared continuous equations and the full interval of each independent input. It excludes event commands, physical safety and unmodeled effects.</p>
  </section>;
}

function Step({r,exact}:{r:Check;exact:boolean}){
  const {a}=useStudio();
  return <section>
    <div className="st-strip"><h3>Numerical step</h3><span>{a.book.method.toUpperCase()}</span></div>
    <div className="iv-cell"><span>Model step</span><span>{fraction(r.step,exact)} {r.timeUnit}</span></div>
    <div className="iv-cell"><span>Forward Euler ceiling</span><span>{r.euler.ceiling?fraction(r.euler.ceiling,exact)+" "+r.timeUnit:"Unbounded"}</span></div>
    <p className="iv-note">{r.euler.ceiling?.n===0n?"An outward rate makes every positive Euler step unsafe at this boundary.":r.method==="rk4"?"The ceiling applies only to Euler. Check RK4 separately.":r.euler.within?"The step preserves the stock intervals in exact arithmetic.":"Reduce the model step before using Euler."}</p>
    <details><summary>What was checked</summary>
      <p className="iv-note">The checker tests inward rates on every boundary, starting values and declared outputs. Each product can use a changing quantity once. This makes corner checks exact over the full box.</p>
      <p className="iv-note">{r.work.corners.toLocaleString("en-US")} local corner evaluations. In the complete model there are {r.work.globalCorners} stock and input combinations at the endpoints for one setting.</p>
      <p className="iv-note">A passing result applies to the declared continuous model. Physical safety, discrete events and numerical integration need separate reviews.</p>
    </details>
  </section>;
}
