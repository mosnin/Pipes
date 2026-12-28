import type {Assembly} from "@/domain/studio/assemble";
import {jointAxes} from "@/domain/studio/architecture/joint";
import {placementSpace} from "@/domain/studio/architecture/space";
import {intervals,type Plan} from "@/domain/studio/sweep/plan";
import type {Point} from "@/domain/studio/sweep/reduce";

export type Dimension={label:string;values:string[];numeric?:boolean};
export type Placement={rank:string;choices:number[];cost:number;changes:number;part:number};
export function dimensions(a:Assembly,p:Plan){
  const family=a.book.family!;
  const spec=p.request.study;
  const axes=jointAxes(a,spec.axes,[]);
  const space=placementSpace(family,spec.synthesis!.budget,axes);
  const dims:Dimension[]=family.slots.map(s=>({
    label:s.path,values:[a.scopes.get(s.path)?.definition.name??"Installed",...s.options.map(id=>{
      const m=family.variants.find(v=>v.id===id)!.model;
      return m.definitions.find(d=>d.id===m.root)?.name??id;
    })]
  }));
  for(const axis of axes)dims.push({label:axis.path,numeric:true,values:axis.values.map(String)});
  const placements=new Map<string,Placement>();
  for(const [i,rank] of ["0",...intervals(p)].entries()){
    const v=space.describe(space.decode(BigInt(rank)))!;
    placements.set(rank,{...v,part:Math.floor((i-1)/p.quote.partSize)});
  }
  return {dims,placements};
}
export type Space=ReturnType<typeof dimensions>;
export function projection({dims,placements}:Space,index:number){
  const cols=dims[index].values.map((v,i)=>({v,i}));
  if(dims[index].numeric)cols.sort((a,b)=>Number(a.v)-Number(b.v));
  type Row={key:string;labels:string[];cells:Map<number,Placement>;order:number[]};
  const rows=new Map<string,Row>();
  for(const p of placements.values()){
    const others=p.choices.map((v,j)=>index===j?-1:v);
    const key=others.join("/");
    let row=rows.get(key);
    if(!row){
      const labels=others.flatMap((k,j)=>k<0?[]:[dims[j].numeric?dims[j].label+" "+dims[j].values[k]:dims[j].values[k]]);
      row={key,cells:new Map(),labels,order:others};
      rows.set(key,row);
    }
    row.cells.set(p.choices[index],p);
  }
  return {cols,rows:[...rows.values()].sort((a,b)=>{
    for(let i=0;i<a.order.length;i++)if(a.order[i]!==b.order[i])return a.order[i]-b.order[i];
    return 0;
  })};
}
export function label(p:Placement,dims:Dimension[]){
  return p.choices.map((i,k)=>dims[k].label+" "+dims[k].values[i]).join(", ");
}
export type Snapshot={
  checked:Map<string,Point>;active:Set<number>;completed:Set<number>;
  winner?:string;frontier:Set<string>;shortlist:Set<string>;started:boolean;
};
export function stage(p:Placement,s:Snapshot){
  const row=s.checked.get(p.rank);
  if(row)return row.invalid?"Invalid":row.passed?"Passed":row.disagreements?"Disagreement":"Failed";
  if(s.active.has(p.part))return "Running";
  if(s.completed.has(p.part))return "Screened";
  return s.started?"Queued":"Planned";
}
