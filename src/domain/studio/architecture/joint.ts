import type {Assembly} from "../assemble";
import {applySettings} from "../composition";
import {type Book,fail,within} from "../format";
import type {Settings} from "../evaluate";
import type {Proposal} from "./space";

export type Levels={path:string;values:number[]};

/** Every parameter has a zero-cost incumbent choice. Keep it first even
 * if absent from the request. Preserve the supplied order of alternatives. */
export function jointAxes(a:Assembly,axes:Levels[],operating:Settings[]){
  if(axes.length>6)fail("Choose up to six settings.");
  const seen=new Set<string>();
  return axes.map(({path,values})=>{
    if(seen.has(path))fail("Choose different parameters for each axis.");
    seen.add(path);
    const base=a.controls.get(path);
    if(base===undefined)fail("Choose an adjustable parameter. Check "+path+".");
    if(a.book.family?.slots.some(s=>within(path,s.path)))
      fail("Keep settings outside replaceable systems. Expose "+path+" through an input port first.");
    if(operating.some(row=>Object.hasOwn(row,path)))
      fail("Vary "+path+" separately from the operating conditions. A condition cannot override a design setting.");
    if(!values.length||values.length>64||!values.every(Number.isFinite))fail("Give each setting 1 to 64 finite alternatives.");
    const all=Array.from(new Set([base,...values]));
    if(all.length<2)fail("Add a different value for "+path+" or remove the setting.");
    return {path,values:all};
  });
}

/** Only position choices enter the structural compiler. Changes and rank
 * count all decisions, so changing a setting is an intervention too. */
export function splitProposal(p:Proposal,axes:Levels[],slots:number){
  if(!axes.length)return {architecture:p,settings:{} as Settings};
  const settings:Settings={};
  const indices=p.choices.slice(slots);
  if(indices.length!==axes.length)fail("The number of design settings changed.");
  axes.forEach((axis,i)=>{
    const value=axis.values[indices[i]];
    if(value===undefined)fail("The design setting is outside the grid.");
    settings[axis.path]=value;
  });
  return {settings,architecture:{...p,choices:p.choices.slice(0,slots),indices}};
}

/** Apply the same parameter overrides during screening and replay. Do
 * not rewrite defaults on unaffected installations. Retain scenarios. */
export function tune(a:Assembly,settings:Settings):Book{
  const changed=Object.fromEntries(Object.entries(settings).filter(([key,value])=>a.controls.get(key)!==value));
  if(!Object.keys(changed).length)return a.book;
  const next=applySettings(a,changed);
  delete next.family;
  return next;
}
