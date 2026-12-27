// Independent finite oracle over every whole-percentage mix. The linear
// problem has integral vertices for these budgets. Also challenge the graph
// against direct inequalities, including points, segments and empty regions.
import assert from "node:assert/strict";
import {createJiti} from "jiti";
import {resolve} from "node:path";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {adverse,tolerance,region,neighborhood,nearest}=load("@/domain/cloud/stress/geometry");
let s=119271;
const draw=n=>((s=(Math.imul(1664525,s)+1013904223)>>>0)>>>5)%n;
const mixes=[];
for(let a=0;a<=100;a++)for(let b=0;b<=100-a;b++)mixes.push([a,b,100-a-b]);
const tv=(p,q)=>p.reduce((sum,v,i)=>sum+Math.max(0,v-q[i]),0);
const dot=(p,q)=>p.reduce((sum,v,i)=>sum+v*q[i],0);
const includes=(poly,p)=>{
  if(!poly.length)return false;
  let sign=0;
  for(const [i,a] of poly.entries()){
    const b=poly[(i+1)%poly.length];
    const dx=b[0]-a[0],dy=b[1]-a[1],x=p[0]-a[0],y=p[1]-a[1];
    const cross=dx*y-dy*x;
    if(Math.abs(cross)<1e-8){
      if(x*(x-dx)+y*(y-dy)<=1e-8)return true;
    }else{
      if(sign*cross<0)return false;
      sign=Math.sign(cross);
    }
  }
  return poly.length>2&&sign!==0;
};
let optima=0,limits=0,predicates=0;
for(let i=0;i<600;i++){
  const center=mixes[draw(mixes.length)], shift=draw(101), target=draw(101);
  const rates=Array.from({length:1+draw(7)},()=>[draw(101),draw(101),draw(101)]);
  const zone=region(rates,target), nearby=neighborhood(center,shift);
  const byDistance=Array(101).fill(Infinity);
  const f=rates[0];
  for(const p of mixes){
    const d=tv(center,p);
    byDistance[d]=Math.min(byDistance[d],dot(p,f));
    if(includes(zone,p)!==rates.every(r=>dot(p,r)>=target*100))assert.fail(JSON.stringify({p,zone,rates,target}));
    if(includes(nearby,p)!==(d<=shift))assert.fail(JSON.stringify({p,nearby,center,shift,d}));
    predicates+=2;
  }
  let max=null;
  for(let r=0;r<=100;r++){
    if(r>0)byDistance[r]=Math.min(byDistance[r],byDistance[r-1]);
    const w=adverse(center,f,r);
    assert.equal(dot(w.weights,f),byDistance[r]);
    assert.equal(w.rate,byDistance[r]/100);
    assert.equal(tv(w.weights,center),w.moved);
    assert(w.moved<=r);
    if(byDistance[r]>=target*100)max=r;
    optima++;
  }
  assert.equal(tolerance(center,f,target),max);
  limits++;
}
for(const p of mixes)assert.deepEqual(nearest(p),p);
for(let i=0;i<10000;i++){
  const p=nearest(Array.from({length:3},()=>draw(30000)/71-150));
  assert.equal(p.reduce((a,b)=>a+b),100);
  assert(p.every(v=>Number.isInteger(v)&&v>=0));
}
console.log(JSON.stringify({engine:"fabric1.regime-geometry.v1",mixes:mixes.length,optima,limits,predicates}));
