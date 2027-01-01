import {fail} from "../format";
import {zero,one,type Q} from "../invariance/fraction";

// Compare two installed continuous systems under the same switching history.
// Every column tracks one pair of responses to the same impulse. Its entries
// are Taylor derivatives, not a trajectory evaluated at zero-length holds.
export type Pair={left:number;right:number};
export type Rate={left:Q[][];right:Q[][];next:number[]};
export type Problem={modes:Rate[];sources:Pair[];readings:Pair[]};
export type Link=[mode:number,parent:number];
export type Column={vector:Q[];mode:number;parent:number;changes:number;order:number};
export type Sequence={mode:number;power:number}[];
export type Result={first:number|null;fixed:(number|null)[]};
export type Sheet={links:Link[];rows:Column[];ranks:number[];results:Result[]};

const limit=5_000_000;
export class Effort{
  used=0;
  add(n:number){
    this.used+=n;
    if(this.used>limit)fail("Response comparison reached the work limit. Use fewer inputs, regimes or coupled states.");
  }
}
export function validate({modes,sources,readings}:Problem){
  if(!modes.length||modes.length>8)fail("Compare one to eight regimes.");
  const a=modes[0].left.length,b=modes[0].right.length;
  if(!a||!b||a+b>64)fail("Use up to 64 states across the two designs, including lag stages.");
  if(!sources.length||!readings.length||sources.length>8||readings.length>16)fail("Choose 1–8 disturbances and 1–16 readings.");
  const check=(x:number,n:number)=>Number.isInteger(x)&&x>=0&&x<n;
  for(const p of [...sources,...readings])
    if(!check(p.left,a)||!check(p.right,b))fail("Unknown response coordinate.");
  const valid=(m:Q[][],n:number)=>m.length===n&&m.every(row=>row.length===n);
  for(const [i,m] of modes.entries()){
    if(!valid(m.left,a)||!valid(m.right,b))fail("Keep state coordinates fixed across regimes.");
    if(new Set(m.next).size!==m.next.length||m.next.some(j=>!check(j,modes.length)||j===i))
      fail("Use distinct exits to other regimes.");
  }
  return {a,b,n:a+b};
}
export function pulse(p:Pair,a:number,n:number){
  return Array.from({length:n},(_,i)=>i===p.left||i===a+p.right?one:zero);
}
function derive(m:Rate,v:Q[],work:Effort){
  function multiply(rows:Q[][],base:number){
    work.add(rows.length**2);
    return rows.map(row=>row.reduce((t,x,j)=>x.n?t.plus(x.times(v[j+base])):t,zero));
  }
  return multiply(m.left,0).concat(multiply(m.right,m.left.length));
}

// Store a triangular basis per regime. Eliminate in discovery order.
// Never propagate a reduced column as if it were an actual path.
function extend(basis:{pivot:number;row:Q[]}[],v:Q[],work:Effort){
  const r=v.slice();
  for(const {pivot,row} of basis){
    const k=r[pivot];
    if(k.n){
      work.add(r.length);
      for(let j=0;j<r.length;j++)if(row[j].n)r[j]=r[j].minus(k.times(row[j]));
    }
  }
  const pivot=r.findIndex(x=>x.n!==0n);
  if(pivot<0)return false;
  const k=r[pivot];
  work.add(r.length);
  basis.push({pivot,row:r.map(x=>x.n?x.over(k):zero)});
  return true;
}

export function path(rows:Column[],index:number):Sequence{
  const sequence:Sequence=[];
  while(index!==-1){
    const {mode,parent}=rows[index];
    const tail=sequence.at(-1);
    if(tail?.mode===mode)tail.power++;
    else sequence.push({mode,power:0});
    index=parent;
  }
  return sequence.reverse();
}

function explore(p:Problem,source:Pair,a:number,n:number,work:Effort):Sheet{
  const spaces=p.modes.map((): {pivot:number;row:Q[]}[]=>[]);
  const rows:Column[]=[];
  const results:Result[]=p.readings.map(()=>({first:null,fixed:p.modes.map(()=>null)}));
  // Close the rate action inside every regime before crossing another
  // edge. Thus the first visible discrepancy minimizes handoffs, even if
  // a shorter derivative word would need more changes of regime.
  let pending:Link[]=p.modes.map((_,i)=>[i,-1]);
  for(let changes=0;pending.length;changes++){
    const now=pending;
    pending=[];
    for(const [mode,parent] of now){
      const before=rows[parent],same=before?.mode===mode;
      const m=p.modes[mode];
      const v=!before?pulse(source,a,n):same?derive(m,before.vector,work):before.vector;
      if(!extend(spaces[mode],v,work))continue;
      const i=rows.length,order=(before?.order??0)+Number(same);
      rows.push({mode,parent,vector:v,changes,order});
      for(const [j,{left,right}] of p.readings.entries()){
        if(v[left].cmp(v[a+right])){
          const r=results[j];
          if(r.first===null||rows[r.first].changes===changes&&order<rows[r.first].order)r.first=i;
          if(!changes)r.fixed[mode]??=i;
        }
      }
      now.push([mode,i]);
      for(const target of m.next)pending.push([target,i]);
    }
  }
  return {rows,results,links:rows.map(r=>[r.mode,r.parent]),ranks:spaces.map(b=>b.length)};
}

export function compare(p:Problem){
  const {a,n}=validate(p),work=new Effort();
  const sheets=p.sources.map(source=>explore(p,source,a,n,work));
  return {sheets,work:work.used};
}
