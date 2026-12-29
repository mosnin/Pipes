"use client";

import {useState,type ReactNode} from "react";
import {SurfaceButton} from "@/components/ui/button";
import type {Observation,Side,Attainment,Proof,Section} from "@/domain/studio/contracts/proof";
import {Action} from "@/components/cloud/ui";
import {toggleList} from "../controls";
import {Pages} from "../merge/shared";
import {approximate,captions,decimal,formula,lane,sides} from "./format";

const explanation={
  boundary:"The largest value permitted by the published rules of the subsystems, with their inputs checked first.",
  local:"The largest value from the equations inside this system over its own allowed inputs.",
  installed:"The largest value from the equations when driven by the complete system, including shared inputs."
};
const define={
  gap:"The declared limits allow a combination that the equations rule out.",
  local:"The equations can exceed the limit in isolation. The parent restricts the reachable inputs.",
  blocked:"A prerequisite failed. This check cannot depend on the missing promise.",
  violation:"The installed equations can exceed this limit. Check the model or its inputs before changing the contract.",
  verified:"All three bounds meet the limit for this check."
};

function Quantity({value,unit}:{value:string;unit?:string}){
  return <span className="pc-num" title={value}>{decimal(value)}{unit&&unit!=="1"&&" "+unit}</span>;
}

function Chart({row:r,side,choose}:{row:Observation;side:Side;choose:(s:Side)=>void}){
  const max=approximate(r.rule.max);
  const numbers=sides.map(s=>approximate(r[s]?.value??"0"));
  const lo=Math.min(0,max,...numbers),hi=Math.max(0,max,...numbers);
  const x=(n:number)=>hi===lo?0:100*(n-lo)/(hi-lo);
  return <div className="pc-chart" role="group" aria-label="Maximum by calculation">
    <div className="pc-scan pc-labels"><span>Calculation</span><span>Limit {decimal(r.rule.max)}</span>
      <span>Maximum</span><span>Margin</span></div>
    {sides.map((s,i)=>{
      const b=r[s],n=x(numbers[i]),z=x(0),threshold=x(max),unsafe=b?.margin.startsWith("-");
      return <SurfaceButton type="button" key={s} className="pc-scan" aria-label={lane[s]+" evidence"}
        aria-pressed={s===side} onClick={()=>choose(s)} disabled={!b} data-mark={!b||unsafe||undefined}>
        <span>{lane[s]}</span>
        <span className="pc-track" aria-hidden="true">
          {b&&<><i style={{left:Math.min(n,z)+"%",width:Math.abs(n-z)+"%"}}/>
            {unsafe&&<i className="pc-excess" style={{left:threshold+"%",width:Math.max(0,n-threshold)+"%"}}/>}</>}
          <b style={{left:threshold+"%"}}/>
        </span>
        {b?<><Quantity value={b.value}/><Quantity value={b.margin}/></>:<><span>Held</span><span>—</span></>}
      </SurfaceButton>;
    })}
  </div>;
}

function Bound({bound:b,side}:{bound:Attainment;side:Side}){
  const [tab,set]=useState<"Support"|"At maximum">("Support");
  return <section className="st-block st-list pc-proof" aria-label="Evidence">
    <div className="pc-line"><h3>{lane[side]}</h3>
      {toggleList(["Support","At maximum"] as const,tab,set,"Evidence detail")}</div>
    <p>{explanation[side]}</p>
    <code>{formula(b.objective)} ≤ {b.value}</code>
    {tab==="Support"?<>
      {b.support.length?<><small>Multiply each constraint by its weight and add. The result proves the upper bound.</small>
        <Pages unit="constraints" rows={b.support} show={rows=><div role="list" aria-label="Supporting constraints">
          {rows.map((t,i)=><div key={i} role="listitem" className="pc-proofrow">
            <span>{t.name}<code>{formula(t.terms)} ≤ {t.max}</code></span><b>× {t.weight}</b>
          </div>)}
        </div>}/></>:<p>The objective is constant. No supporting constraints needed.</p>}
    </>:<>
      <small>One feasible assignment attaining this bound. Maxima on different rows can require different inputs.</small>
      <Pages unit="coordinates" rows={Object.entries(b.point)} show={rows=><div role="list" aria-label="Maximizing assignment">
        {rows.length?rows.map(([id,value])=><div role="listitem" className="pc-proofrow" key={id}>
          <code>{id}</code><b>{value}</b></div>):<p>No adjustable inputs.</p>}
      </div>}/>
    </>}
  </section>;
}

type DetailProps={proof:Proof;node:Section;row:Observation;refine?:ReactNode;tryRule?:(id:string)=>void;visit:(path:string)=>void};

function Explain({proof:p,row:r,tryRule,visit,refine}:DetailProps){
  const diff=r.difference,options=p.proposals.filter(x=>x.source===r.id);
  if(!diff)return null;
  return <section className="st-block st-list pc-explain" aria-label="Gap explanation">
    <h3>Where the gap comes from</h3>
    <p>At the same inputs, replacing the allowed outputs with their equations brings the total from{" "}
      <Quantity value={r.boundary!.value} unit={r.rule.unit}/> to <Quantity value={diff.direct} unit={r.rule.unit}/>.</p>
    <Pages rows={[...diff.parts].sort((a,b)=>approximate(b.amount)-approximate(a.amount))} unit="contributions"
      show={items=><div>{items.map(d=><SurfaceButton type="button" key={d.path} className="pc-source"
        aria-label={"Inspect "+d.path} onClick={()=>visit(d.path)}>
        <span>{p.nodes.find(n=>n.path===d.path)?.name}<small>{formula(d.direction)}</small></span>
        <span>{decimal(d.seen)} → {decimal(d.fit)}</span>
        <b>{d.amount.startsWith("-")||d.amount==="0"?"":"+"}<Quantity value={d.amount} unit={r.rule.unit}/></b>
      </SurfaceButton>)}</div>}/>
    {options.map(q=><div className="pc-suggest" key={q.id}>
      <div className="pc-line"><h3>Suggested rule · {q.definition}</h3>
        {tryRule&&<Action primary onClick={()=>tryRule(q.id)}>Try rule</Action>}</div>
      <code>{formula(Object.fromEntries(Object.entries(q.clause.terms).map(([k,v])=>[k,String(v)])))} ≤ {q.clause.max}</code>
      <small>Checked against {q.copies} installed {q.copies===1?"copy":"copies"}. Recheck the parent to see what changes.</small>
    </div>)}
    {!!p.proposals.length&&refine}
    {!p.direct&&<small>Resolve equation failures before strengthening any promises.</small>}
    {p.limited&&<small>Suggestion budget reached. Some gaps may need manual review.</small>}
  </section>;
}

export function Evidence(props:DetailProps){
  const {row:r,node,proof:p}=props;
  const [selected,pick]=useState<Side>(()=>r.status==="local"?"local":r.status==="violation"?"installed":r.boundary?"boundary":"local");
  const side=r[selected]?selected:"local";
  const target=p.nodes.find(n=>n.path===r.part)!;
  return <>
    <section className="st-block st-list pc-result" aria-label="Selected check">
      <div className="pc-line"><h3>{r.rule.name}</h3>
        <span data-mark={r.status!=="verified"||undefined}>{captions[r.status]}</span>
      </div>
      <small>{r.role==="requires"?node.name+" feeds "+target.name:node.name+" promises"} · {r.rule.unit} · {r.id}</small>
      <code>{formula(r.rule.terms)} ≤ {r.rule.max}</code>
      <Chart row={r} side={side} choose={pick}/>
      <p>{define[r.status]}</p>
    </section>
    <Explain {...props}/>
    <Bound key={side} side={side} bound={r[side]!}/>
  </>;
}
