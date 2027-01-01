import {assignment,type AssignmentBook,type Inventory} from "../../../../integrations/fabric1/assignment.mjs";
import {platform} from "../map";
import {drift,names,titles,type Receipt} from "./evidence";

export type Mode="read"|"task";
export const stages=["Declared","Observed","Unverified","Changed","Missing"] as const;
type Outcome=typeof stages[number];
export type Unit={name:string;group:string;label:string;status:Outcome;missing:string[];changed:string[];required:string[];omitted:string[]};
type Effect=AssignmentBook["tools"][string]["effect"];

export function assess(book:AssignmentBook,file:Receipt,listing?:Inventory){
  const sections=file.sections.map(row=>{
    const total=names[row.key].length;
    return {...row,title:titles[row.key],total,count:total-row.missing.length-row.changed.length,
      drift:drift(row),entries:names[row.key].map(name=>({name,
        status:row.missing.includes(name)?"Missing":row.changed.includes(name)?"Changed":"Declared"}))};
  });
  const declaration=sections.find(v=>v.key==="tools")!;
  const product=sections.find(v=>v.key==="product")!;
  const routeMismatch=product.changed.includes("MCP endpoint")||product.changed.includes("Product identity");
  const toolNames=Object.keys(book.tools).sort();
  if(toolNames.join("|")!==names.tools.slice().sort().join("|"))throw Error("The tool catalogs differ in this build.");
  const tools=toolNames.map(name=>{
    const assigned=book.tools[name];
    const declared=declaration.missing.includes(name)?"Missing":declaration.changed.includes(name)?"Changed":"Declared";
    const seen=!listing?"Unverified":listing.missing.includes(name)?"Missing":listing.changed.includes(name)?"Changed":"Observed";
    const status:Outcome=declared!=="Declared"?declared:routeMismatch?"Unverified":!listing?"Declared":seen;
    const skills=Object.keys(book.skills).filter(k=>book.skills[k].tools.includes(name));
    const areas=platform.filter(p=>p.tools.includes(name)).map(p=>p.id);
    return {name,declared,seen,status,skills,areas,effect:assigned.effect as Effect,requires:assigned.needs};
  });
  const statuses=new Map(tools.map(v=>[v.name,v.status]));
  const row=(name:string,label:string,group:string,required:string[],omitted:string[]):Unit=>{
    const missing=required.filter(k=>statuses.get(k)==="Missing");
    const changed=required.filter(k=>statuses.get(k)==="Changed");
    const status:Outcome=changed.length?"Changed":missing.length?"Missing":
      !required.length||required.some(t=>!statuses.has(t)||statuses.get(t)==="Unverified")?"Unverified":
      listing?"Observed":"Declared";
    return {name,group,label,status,missing,changed,required,omitted};
  };
  const areas=platform.map(p=>row(p.id,p.title,p.group,p.tools,[]));
  const skills=(mode:Mode)=>Object.entries(book.skills).map(([name,v])=>{
    const a=assignment(book,{mode,skills:[name]});
    return "error" in a?row(name,name,"Skill",[],v.tools):row(name,name,"Skill",a.mcpTools,a.omitted);
  });
  const work=skills("task"),read=skills("read");
  function summarize(items:{status:Outcome}[]){
    const count=(key:Outcome)=>items.filter(v=>v.status===key).length;
    const declared=count("Declared"),observed=count("Observed"),unknown=count("Unverified");
    return {total:items.length,declared,observed,covered:declared+observed,unknown,gaps:items.length-declared-observed-unknown};
  }
  const exposure=tools.map(t=>({
    ...t,
    affectedWork:work.filter(r=>r.required.includes(t.name)).length,
    affectedRead:read.filter(r=>r.required.includes(t.name)).length,
    lastGap:work.filter(r=>r.required.includes(t.name)&&r.changed.length+r.missing.length===1&&
      (r.missing.includes(t.name)||r.changed.includes(t.name))&&!routeMismatch).map(r=>r.name)
  })).sort((a,b)=>b.lastGap.length-a.lastGap.length||b.affectedWork-a.affectedWork||a.name.localeCompare(b.name));
  return {sections,tools:exposure,areas,work,read,routeMismatch,aligned:sections.every(v=>!v.drift),
    totals:{tools:summarize(tools),work:summarize(work),read:summarize(read),areas:summarize(areas)}};
}

export type Impact=ReturnType<typeof assess>;

export function explainBundle(bundle:string[],impact:Impact,mode:Mode){
  const all=mode==="task"?impact.work:impact.read;
  const selected=all.filter(r=>bundle.includes(r.name));
  const dependencies=impact.tools.filter(t=>selected.some(r=>r.required.includes(t.name)));
  const gaps=dependencies.filter(v=>v.status==="Changed"||v.status==="Missing");
  const empty=selected.filter(v=>v.required.length===0).map(v=>v.name);
  const shown=(t:typeof dependencies[number])=>t.status==="Declared"||t.status==="Observed";
  const covered=dependencies.filter(shown).length;
  // Some tools are shared. Repairing a single missing tool may complete
  // several skills. Compute the closure after the whole set is present.
  const completes=impact.routeMismatch?[]:all.filter(v=>v.required.length>0&&v.changed.length+v.missing.length>0&&
    [...v.changed,...v.missing].every(k=>gaps.some(t=>t.name===k))).map(v=>v.name);
  return {dependencies,gaps,empty,completes,covered};
}
