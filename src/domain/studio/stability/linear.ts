import {fail} from "../format";
import {Q,one,zero} from "../invariance/fraction";
import {type Z,Budget,checked,changes,gcd,interpolate,sign} from "./integer";

export const blockLimit=20;
export function integral(rows:Q[][],slope:Q[][]=[]){
  let scale=1n;
  for(const m of [rows,slope])for(const row of m)for(const q of row)scale=checked((scale/gcd(scale,q.d))*q.d);
  const lift=(m:Q[][])=>m.map(row=>row.map(q=>checked(q.n*(scale/q.d))));
  return {matrix:lift(rows),delta:lift(slope),scale};
}

// Faddeev–LeVerrier. Rows are target rates and columns are source states.
// p is monic, highest coefficient first. No rounding in the trace recurrence.
export function characteristic(m:Z[],meter:Budget){
  const n=m.length;
  if(!n||n>blockLimit)fail("Use feedback groups with 1–"+blockLimit+" coupled states including delay stages.");
  const B:Z[]=m.map((r,i)=>r.map((_,j)=>i===j?1n:0n));
  const p=[1n];
  meter.add(n**4);
  for(let k=1;k<=n;k++){
    const product=m.map(row=>row.map((_,j)=>{
      let v=0n;
      for(let h=0;h<n;h++)v+=row[h]*B[h][j];
      return checked(v);
    }));
    let tr=0n;
    for(let i=0;i<n;i++)tr+=product[i][i];
    if(tr%BigInt(k))fail("Characteristic coefficient failed exact division.");
    const value=checked(-tr/BigInt(k));
    p.push(value);
    for(let i=0;i<n;i++){
      B[i]=product[i];
      B[i][i]+=value;
    }
  }
  if(B.some(r=>r.some(Boolean)))fail("Characteristic recurrence did not close.");
  return p;
}
function minors(p:Z,n:number,meter:Budget,all=true){
  // Preserve all leading determinants, including after a zero pivot.
  const a=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>p[2*i+1-j]??0n));
  meter.add(n**3);
  const result:Z=[];
  let prev=1n,parity=1n;
  for(let i=0;i<n;i++){
    if(!a[i][i]){
      if(all){
        result.push(0n);
        for(let j=i+2;j<=n;j++)result.push(minors(p,j,meter,false)[0]);
        return result;
      }
      let r=i+1;
      while(r<n&&!a[r][i])r++;
      if(r===n)return [0n];
      [a[i],a[r]]=[a[r],a[i]];
      parity=-parity;
    }
    const pivot=a[i][i];
    if(all)result.push(pivot);
    for(let j=i+1;j<n;j++)for(let k=i+1;k<n;k++){
      const x=pivot*a[j][k]-a[i][k]*a[j][i];
      if(x%prev)fail("Stability minor failed exact division.");
      a[j][k]=checked(x/prev);
    }
    prev=pivot;
  }
  return all?result:[parity*prev];
}
export function boundaryValue(m:Z[],meter:Budget){
  const p=characteristic(m,meter);
  return minors(p,m.length,meter,false)[0];
}

// P(s+x). The jth Hurwitz minor has degree at most j(j+1)/2 in x,
// since every permutation term has that sum of coefficient indices.
// Its sign for infinitesimal x comes from the FIRST nonzero term.
function translate(p:Z,x:bigint){
  const a=p.slice();
  for(let i=1;i<p.length;i++)for(let j=1;j<=p.length-i;j++)a[j]=checked(a[j]+x*a[j-1]);
  return a;
}
export function inertia(p:Z,meter:Budget){
  const n=p.length-1;
  const d=minors(p,n,meter);
  const pending=d.reduce((m,x,i)=>x===0n?i+1:m,0);
  const count=pending*(pending+1)/2;
  const y=[d];
  for(let j=1;j<=count;j++)y.push(minors(translate(p,BigInt(j)),pending,meter));
  const orders=d.map((q,i)=>{
    if(q)return {order:0,sign:sign(q)};
    const k=i+1;
    const a=interpolate(y.slice(0,1+k*(k+1)/2).map(r=>r[i]));
    const order=a.findIndex(Boolean);
    if(order<1)fail("Cannot verify a zero stability minor.");
    return {order,sign:sign(a[order])};
  });
  function column(reverse:boolean){
    let before=1;
    const signs=[1];
    for(const item of orders){
      const value=reverse&&item.order%2?-item.sign:item.sign;
      signs.push(value*before);
      before=value;
    }
    return signs;
  }
  const right=column(false),left=column(true);
  // +x shifts roots left. −x shifts roots right and adds imaginary-axis roots.
  const growing=changes(right),decaying=n-changes(left);
  const axis=n-growing-decaying;
  if(axis<0)fail("Inconsistent stability counts.");
  return {decaying,growing,axis,orders,right,left,minors:d.map(String)};
}
export function spectrum(m:Q[][],meter:Budget){
  const {matrix,scale}=integral(m);
  const p=characteristic(matrix,meter);
  return {scale:String(scale),polynomial:p.map(String),...inertia(p,meter)};
}
export type Counts={growing:number;decaying:number;axis:number};
export function total(rows:Counts[]):Counts{
  const result={growing:0,decaying:0,axis:0};
  for(const r of rows)for(const key of ["growing","decaying","axis"] as const)result[key]+=r[key];
  return result;
}
export function state(row:Counts){return row.growing?"growing":row.axis?"axis":"decaying";}

// Solve A x + b = 0 including singular consistent systems. In the latter
// case one representative sets the free variables to zero.
export function equilibrium(m:Q[][],b:Q[],meter:Budget){
  const n=m.length;
  if(b.every(q=>!q.n))return {kind:"origin" as const,x:b};
  const rows=m.map((r,i)=>[...r,b[i].neg()]);
  meter.add(n**3);
  const pivots:number[]=[];
  for(let j=0;j<n;j++){
    const i=pivots.length;
    const r=rows.findIndex((row,index)=>index>=i&&row[j].n!==0n);
    if(r<0)continue;
    [rows[r],rows[i]]=[rows[i],rows[r]];
    const pivot=rows[i][j];
    for(let k=j+1;k<=n;k++)rows[i][k]=rows[i][k].over(pivot);
    rows[i][j]=one;
    for(let k=0;k<n;k++)if(k!==i&&rows[k][j].n){
      const v=rows[k][j];
      for(let h=j+1;h<=n;h++)rows[k][h]=rows[k][h].minus(v.times(rows[i][h]));
      rows[k][j]=zero;
    }
    pivots.push(j);
  }
  if(rows.slice(pivots.length).some(r=>r[n].n))return {kind:"none" as const};
  const x=b.map(()=>zero);
  for(const [i,j] of pivots.entries())x[j]=rows[i][n];
  return {kind:pivots.length===n?"unique" as const:"family" as const,x};
}
