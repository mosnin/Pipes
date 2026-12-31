import {ModelError} from "../format";
import {zero,type Q} from "../invariance/fraction";
import {band,transpose,type Band} from "./algebra";
import type {Model} from "./model";

function product(row:Q[],v:Q[]){
  let x=zero;
  for(let j=0;j<row.length;j++)if(row[j].n&&v[j].n)x=x.plus(row[j].times(v[j]));
  return x;
}

// If c A^k d = 0 for k from 0 through n−1, Cayley–Hamilton makes the
// response to d identically zero. This detects opposing effects across
// repeated installations without dropping a small nonzero projection.
// For a held generator use d = A x0 + b. Its contribution is constant.
export function filter(m:Model,q:Model["probes"][number]){
  const n=m.states.length,r=m.raw,k=m.columns.length+1;
  const constants:(Band|null)[]=Array(k).fill(null);
  const quiet:boolean[]=m.channelIds.map(()=>false);
  if(n*n*(n+2*k+quiet.length)*m.probes.length>60_000)return {constants,quiet};
  try {
    const init=transpose(r.starts),held=transpose(r.held),at=transpose(r.a);
    const columns=[...init.map((x,i)=>r.a.map((row,j)=>product(row,x).plus(held[i][j]))),...r.disturbance];
    const hits=columns.map(()=>false);
    let h=q.coefficients;
    for(let step=0;step<n;step++){
      for(let i=0;i<columns.length;i++)if(!hits[i]&&product(h,columns[i]).n)hits[i]=true;
      if(hits.every(Boolean))return {constants,quiet};
      if(step+1<n)h=at.map(row=>product(row,h));
    }
    for(let i=0;i<k;i++)if(!hits[i])
      constants[i]=band(product(q.coefficients,init[i]).plus(q.intercept[i]));
    for(let i=0;i<quiet.length;i++)quiet[i]=!hits[i+k];
  }catch(e){
    // Optional simplification. A long rational product may exceed the
    // algebra budget. All remaining channels then use the ordinary bound.
    if(!(e instanceof ModelError)||!e.message.includes("896 bits"))throw e;
  }
  return {constants,quiet};
}
