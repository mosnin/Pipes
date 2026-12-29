import {fail} from "../format";

/** A value is the worst loss over the two grids. Null means that no
 * certified response is available for this candidate and case. */
export type Option={rank:number;loss:(number|null)[]};
export type Channel={cost:number;tolerance?:number;values:number[]};
export type Capacity={layouts:number;budget:number;priority:"fewest"|"performance"};
export type Policy={inputs:number[];cost:number;ranks:number[];use:number[];loss:number};
export type Level={layouts:number;lowestCost:number|null;best:Policy|null};
export type Finding={
  status:"ready"|"uncovered"|"ambiguous"|"layouts"|"budget";
  chosen:Policy|null;levels:Level[];witness:number[];groups:number[][];confusable:[number,number][];partitions:number;
  least:number|null;cheapest:number|null;withinBudget:number|null;
};

function list(mask:number,size:number){
  const out:number[]=[];
  for(let i=0;i<size;i++)if(mask&(1<<i))out.push(i);
  return out;
}

function byNumber(a:number[],b:number[]){
  for(let i=0;i<Math.min(a.length,b.length);i++){
    if(a[i]!==b[i])return a[i]-b[i];
  }
  return a.length-b.length;
}

function compare(a:Policy,b:Policy,preference:Capacity["priority"]){
  const quality=a.loss-b.loss,complexity=a.use.length-b.use.length||
    a.cost-b.cost||a.inputs.length-b.inputs.length;
  return (preference==="performance"?quality||complexity:complexity||quality)||
    byNumber(a.inputs,b.inputs)||byNumber(a.ranks,b.ranks);
}

export function includes(s:Channel,i:number,value:number){
  const delta=s.tolerance??0;
  return value>=s.values[i]-delta&&value<=s.values[i]+delta;
}
function apart(s:Channel,i:number,j:number){
  const delta=s.tolerance??0;
  return s.values[i]+delta<s.values[j]-delta||s.values[j]+delta<s.values[i]-delta;
}

// If two reading boxes overlap, even at an endpoint, their decisions
// must agree. Equality propagates along a chain of overlapping boxes.
function split(n:number,pairs:[number,number][]){
  const group=Array.from({length:n},(_,i)=>i);
  for(const [i,j] of pairs){
    const a=group[i],b=group[j];
    for(let k=0;k<n;k++)if(group[k]===a)group[k]=b;
  }
  return Array.from(new Set(group),v=>group.flatMap((g,i)=>g===v?[i]:[]));
}

/** The j-th bit is a pair of cases that can be told apart. At most
 * 15 pairs for six cases. One cheapest representative per signature. */
function observations(sensors:Channel[],pairs:[number,number][]){
  const individual=sensors.map(s=>pairs.reduce((v,[a,b],j)=>apart(s,a,b)?v|(1<<j):v,0));
  type Candidate={mask:number;cost:number;inputs:number[]};
  const options=new Map<number,Candidate>();
  const compare=(a:Candidate,b:Candidate)=>a.cost-b.cost||a.inputs.length-b.inputs.length||byNumber(a.inputs,b.inputs);
  for(let subset=0;subset<1<<sensors.length;subset++){
    const inputs=list(subset,sensors.length);
    const mask=inputs.reduce((v,i)=>v|individual[i],0);
    const cost=inputs.reduce((v,i)=>v+sensors[i].cost,0);
    const current=options.get(mask),row={mask,cost,inputs};
    if(!current||compare(row,current)<0)options.set(mask,row);
  }
  return Array.from(options.values()).sort(compare);
}

/** A policy partitions the cases by the response used. Conversely a
 * partition covered by feasible responses is implementable if observations
 * separate every pair of cases with different responses. Each block may
 * independently take its lowest worst loss. This cannot worsen the
 * global maximum, add a layout or require another observation.
 *
 * We enumerate all partitions of at most six cases (Bell(6) = 203).
 * Distinct blocks may collapse to one response. We price only the pairs
 * that actually need distinguishing. */
export function solve(n:number,rows:Option[],sensors:Channel[],capacity:Capacity):Finding{
  if(!["fewest","performance"].includes(capacity.priority)||!Number.isInteger(n)||n<1||n>6||sensors.length>12||rows.length>128||
    rows.some(r=>r.loss.length!==n||r.loss.some(x=>x!==null&&!Number.isFinite(x)))||
    sensors.some(s=>!Number.isSafeInteger(s.cost)||s.cost<0||s.cost>1e9||s.values.length!==n||
      !Number.isFinite(s.tolerance??0)||(s.tolerance??0)<0||
      s.values.some(x=>!Number.isFinite(Math.abs(x)+(s.tolerance??0))))||
    !Number.isSafeInteger(capacity.budget)||capacity.budget<0||capacity.budget>12e9||
    !Number.isInteger(capacity.layouts)||capacity.layouts<1||capacity.layouts>6||
    rows.some(r=>!Number.isSafeInteger(r.rank)||r.rank<0)||new Set(rows.map(r=>r.rank)).size!==rows.length)
    fail("Check the loading cases, sensor prices, layout count and objective values.");
  const full=(1<<n)-1;
  const pairs:[number,number][]=[];
  for(let i=0;i<n;i++)for(let j=0;j<i;j++)pairs.push([i,j]);
  const distinguish=observations(sensors,pairs);
  const confusable=pairs.filter(([i,j])=>!sensors.some(s=>apart(s,i,j)));
  const groups=split(n,confusable);
  const best=Array.from({length:full+1},(_,mask)=>{
    const cases=list(mask,n);
    let cell:{rank:number;loss:number}|null=null;
    if(!mask)return null;
    for(const row of rows){
      if(cases.some(i=>row.loss[i]===null))continue;
      const loss=Math.max(...cases.map(i=>row.loss[i]!));
      if(!cell||loss<cell.loss||loss===cell.loss&&row.rank<cell.rank)cell={loss,rank:row.rank};
    }
    return cell;
  });
  let witness:number[]=[];
  for(const g of groups){
    for(let mask=1;mask<1<<g.length;mask++){
      const cases=list(mask,g.length).map(i=>g[i]);
      const set=cases.reduce((v,i)=>v|(1<<i),0);
      if(!best[set]&&(!witness.length||cases.length<witness.length))witness=cases;
    }
  }
  const levels:Level[]=Array.from({length:n},(_,i)=>({layouts:i+1,lowestCost:null,best:null}));
  let partitions=0;
  function visit(remaining:number,ranks:number[],loss:number){
    if(!remaining){
      ++partitions;
      const mask=pairs.reduce((v,[a,b],j)=>ranks[a]===ranks[b]?v:v|(1<<j),0);
      const found=distinguish.find(x=>(x.mask&mask)===mask);
      if(!found)return;
      const use=Array.from(new Set(ranks)).sort((a,b)=>a-b);
      const row:Policy={inputs:found.inputs,cost:found.cost,use,ranks,loss};
      for(let k=use.length-1;k<n;k++){
        const l=levels[k];
        if(l.lowestCost===null||row.cost<l.lowestCost)l.lowestCost=row.cost;
        if(row.cost<=capacity.budget&&(!l.best||compare(row,l.best,capacity.priority)<0))l.best=row;
      }
      return;
    }
    const anchor=remaining&-remaining;
    for(let set=remaining;set;set=(set-1)&remaining){
      const block=best[set];
      if(!block||!(set&anchor))continue;
      const next=ranks.slice();
      for(let i=0;i<n;i++)if(set&(1<<i))next[i]=block.rank;
      visit(remaining^set,next,Math.max(loss,block.loss));
    }
  }
  visit(full,[],-Infinity);
  const least=levels.find(l=>l.lowestCost!==null)?.layouts??null;
  const cheapest=levels[n-1].lowestCost;
  const withinBudget=levels.find(l=>l.best)?.layouts??null;
  const chosen=levels[Math.min(capacity.layouts,n)-1].best;
  const status=chosen?"ready":witness.length===1?"uncovered":witness.length?"ambiguous":
    least!==null&&least>capacity.layouts?"layouts":"budget";
  return {status,chosen,levels,witness,groups,confusable,partitions,least,cheapest,withinBudget};
}
