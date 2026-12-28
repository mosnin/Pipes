import type {Assembly} from "../assemble";
import {fail} from "../format";
import {combine,exportsValue,LIMITS,safe,SIZING,within} from "./policy";
import {compileTree,type Branch,type Tree} from "./tree";

/** A bag describes disjoint labelled installations. Only their exposed
 * values matter above this boundary. Number and min-cost multiplicity are
 * deliberately separate. The witness uses the unbudgeted library order. */
export type Bag={
  values:number[];ways:bigint;optimal:bigint;
  cost:number;changes:number;rank:bigint
};
type Table=Map<string,Bag>;
type Work={joins:number;states:number;width:number};
export type Footprint={cost:number;changes:number;rank:string;count:string;optimal:string};
export type Point=Footprint & {value:number};
export type Threshold={value:number;ways:string;minimum:number};
export type Line={
  index:number;min?:number;max?:number;lowest?:number;highest?:number;
  eligible:string;levels:number;thresholds:Threshold[];
};
export type Boundary={
  path:string;name:string;domain:string;present:string;feasible:string;states:number;
  inputs:number;outgoing:string[];limits:Line[];best?:Footprint
};
export type Summary={
  engine:typeof SIZING;domain:string;feasible:string;optimal:string;
  positions:number;work:Work;boundaries:Boundary[];frontier:Point[];
  best?:Point;blocking:string[]
};

function footprint(b:Bag):Footprint{
  return {rank:String(b.rank),changes:b.changes,cost:b.cost,count:String(b.ways),optimal:String(b.optimal)};
}
export function preferred(x:Bag,y:Bag){
  return x.cost<y.cost||(x.cost===y.cost&&(x.changes<y.changes||(x.changes===y.changes&&x.rank<y.rank)));
}
function total(rows:Bag[]){
  return rows.reduce((n,r)=>n+r.ways,0n);
}
function add(work:Work,table:Table,b:Bag,keys:number[]){
  const id=keys.map(i=>b.values[i]).join(",");
  const prev=table.get(id);
  if(!prev){
    if(++work.states>LIMITS.states||table.size>=LIMITS.width)
      fail("Too many distinct summaries. Use fewer fields, coarser units or separate the library.");
    table.set(id,b);
    work.width=Math.max(work.width,table.size);
    return;
  }
  const same=prev.cost===b.cost;
  const winner=preferred(b,prev)?b:prev;
  const optimal=same?prev.optimal+b.optimal:winner.optimal;
  table.set(id,{...winner,ways:prev.ways+b.ways,optimal});
}

function cross(work:Work,b:Branch,left:Bag[],right:Bag[]) {
  work.joins+=left.length*right.length;
  if(work.joins>LIMITS.joins)fail("Too many boundary combinations. Limit the fields, split the library or use a sampled search.");
  const out:Table=new Map();
  for(const l of left)for(const r of right){
    const values=l.values.slice();
    for(const i of b.active)values[i]=combine(values[i],r.values[i],b.ops[i]);
    add(work,out,{values,ways:l.ways*r.ways,optimal:l.optimal*r.optimal,
      cost:l.cost+r.cost,changes:l.changes+r.changes,rank:l.rank+r.rank},b.active);
  }
  return Array.from(out.values());
}
export function includeFixed(b:Branch,v:number[]){
  const values=v.slice();
  for(const [i,n] of values.entries()){
    // Fixed demand only occurs on reservation totals, never on minima.
    const charge=b.ops[i]==="min"?n:combine(n,b.fixed[i],b.ops[i]);
    values[i]=safe(charge+b.own[i]);
  }
  return values;
}

/** Exact local sensitivity. Change a single one-sided bound while holding
 * every other boundary rule and descendant fixed. No parent constraint
 * is implied on a non-root line. Cumulative counts remain decimal text. */
function sensitivity(b:Branch,rows:Bag[],i:number):Line {
  const r=b.rules[i]!;
  let eligible=0n;
  let lowest=Infinity,highest=-Infinity;
  const bins=new Map<number,{ways:bigint;cost:number}>();
  for(const row of rows){
    if(!b.active.every(k=>k===i||within(row.values[k],b.rules[k])))continue;
    const amount=row.values[i];
    lowest=Math.min(lowest,amount);
    highest=Math.max(highest,amount);
    eligible+=row.ways;
    if(r.min!==undefined&&r.max!==undefined)continue;
    const prev=bins.get(amount);
    if(!prev)bins.set(amount,{ways:row.ways,cost:row.cost});
    else { prev.ways+=row.ways;prev.cost=Math.min(prev.cost,row.cost); }
  }
  let cumulative=0n,minimum=Infinity;
  const levels=Array.from(bins.keys()).sort((a,c)=>r.min===undefined?a-c:c-a);
  const thresholds:Threshold[]=[];
  const stride=Math.max(1,Math.ceil(levels.length/1024));
  const cap=r.min??r.max!;
  let selected=levels.length-1;
  while(selected>=0&&(r.min===undefined?levels[selected]>cap:levels[selected]<cap))selected--;
  for(const [j,value] of levels.entries()){
    const bin=bins.get(value)!;
    cumulative+=bin.ways;
    minimum=Math.min(minimum,bin.cost);
    if(j%stride===0||j===levels.length-1||j===selected)thresholds.push({value,ways:String(cumulative),minimum});
  }
  return {index:i,...(r.min===undefined?{}:{min:r.min}),...(r.max===undefined?{}:{max:r.max}),
    ...(eligible?{lowest,highest}:{}),eligible:String(eligible),levels:levels.length,thresholds};
}

export function reduceTree(tree:Tree):Summary {
  const {space,policy,axis}=tree;
  const boundaries:Boundary[]=[];
  const work={joins:0,states:0,width:0};
  function visit(b:Branch):{domain:bigint;rows:Bag[]}{
    let rows:Bag[]=[],domain=1n;
    if(b.choices.length){
      domain=BigInt(b.choices.length);
      rows=b.choices.map((o,i)=>({rank:o.rank,ways:1n,optimal:1n,values:o.values,changes:i?1:0,cost:o.cost}));
    }else{
      const parts=b.children.map(visit);
      // Small interfaces first. The operations are commutative, including
      // addition of independent mixed-radix contributions to the rank.
      parts.sort((x,y)=>x.rows.length-y.rows.length);
      for(const [index,part] of parts.entries()){
        domain*=part.domain;
        rows=index?cross(work,b,rows,part.rows):part.rows;
      }
      rows=rows.map(row=>({...row,values:includeFixed(b,row.values)}));
    }
    const present=total(rows);
    const limits=b.active.filter(i=>b.rules[i]?.min!==undefined||b.rules[i]?.max!==undefined).map(i=>sensitivity(b,rows,i));
    const table:Table=new Map();
    for(const row of rows){
      if(!b.active.every(i=>within(row.values[i],b.rules[i])))continue;
      const values=row.values.slice();
      for(const i of b.send)values[i]=safe(exportsValue(values[i],b.rules[i]));
      add(work,table,{...row,values},b.send);
    }
    const out=Array.from(table.values());
    const min=out.length?out.reduce((x,y)=>preferred(x,y)?x:y):undefined;
    const feasible=String(total(out));
    boundaries.push({path:b.path,name:b.name,domain:String(domain),present:String(present),feasible,
      inputs:rows.length,states:out.length,outgoing:b.send.map(i=>policy.fields[i].id),limits,
      ...(min?{best:footprint(min)}:{})});
    return {domain,rows:out};
  }
  const root=visit(tree.root);
  if(root.domain!==space.total)fail("The library changed while sizing the system.");
  if(root.rows.length>LIMITS.levels)fail("Use a coarser trade-off axis.");
  const levels=root.rows.map(r=>({...footprint(r),value:axis<0?0:r.values[axis]}));
  const direction=policy.axis?.direction==="max"?-1:1;
  levels.sort((x,y)=>direction*(x.value-y.value));
  let min=Infinity;
  const frontier:Point[]=[];
  for(const item of levels)if(item.cost<min){
    min=item.cost;
    frontier.push(item);
  }
  frontier.reverse();
  const best=frontier[0];
  if(best){
    const {rank,changes,cost,count,optimal}=best;
    boundaries[boundaries.length-1].best={rank,changes,cost,count,optimal};
  }
  const optimal=levels.reduce((n,r)=>r.cost===min?n+BigInt(r.optimal):n,0n);
  const blocking=boundaries.filter(b=>b.feasible==="0"&&b.present!=="0").map(b=>b.path);
  return {engine:SIZING,domain:String(root.domain),feasible:String(total(root.rows)),optimal:String(optimal),
    positions:space.prices.length,work,boundaries:boundaries.reverse(),frontier,...(best?{best}:{}),blocking};
}
export function solveSizing(a:Assembly,input:unknown) {
  return reduceTree(compileTree(a,input));
}
