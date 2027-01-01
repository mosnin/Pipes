// Independent truth-table oracle for nested fault gates. Direct enumeration is
// intentionally limited to small models. No decision-diagram code in the oracle.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {Decisions,MinimalSets}=load("@/domain/studio/failure/decisions");
let state=33731;
const draw=n=>{state=state*48271%2147483647;return state%n;};
const results=[], digest=m=>createHash("sha256").update(JSON.stringify(m)).digest("hex");
let maxDelta=0,assignments=0,derivatives=0,cutsets=0;
const runs=1024;
for(let i=0;i<runs;i++){
  const n=1+draw(10),p=Array.from({length:n},()=>draw(21)/20);
  const specs=[];
  for(let j=0,m=1+draw(12);j<m;j++) {
    const terms=Array.from({length:1+draw(6)},()=>draw(n+j));
    // Reusing the same child or a repeated source is intentional.
    if(j) terms.unshift(n+j-1);
    specs.push({terms,k:1+draw(terms.length)});
  }
  const fixed=new Map();
  if(i%2) for(let j=0;j<n;j++) if(draw(4)===0) fixed.set(j,!!draw(2));
  const b=new Decisions(), refs=p.map((_,i)=>b.event(i));
  for(const {terms,k} of specs) refs.push(b.threshold(terms.map(x=>refs[x]),k));
  const selected=b.restrict(refs.at(-1),fixed);
  const measured=b.evaluate(selected,p);
  const call=b.evaluator(selected);
  assert.equal(call.value(p),measured.risk[selected]);
  const z=new MinimalSets(b);
  const found=[];
  let offset=0;
  do {
    const page=z.page(selected,offset,3);
    for (const r of page.rows) found.push(r.reduce((m,key)=>m|(1<<key),0));
    offset=page.next;
  }while(offset!==undefined);
  const order=m=>m.toString(2).replaceAll("0","").length;
  assert(found.every((x,j)=>!j || order(x)>=order(found[j-1])));
  const reference=[], importance=Array(n).fill(0);
  let failure=0;
  const truth=[];
  for(let mask=0;mask<2**n;mask++){
    const v=p.map((_,j)=>fixed.get(j)??!!(mask&(1<<j)));
    for(const {terms,k} of specs) v.push(terms.filter(j=>v[j]).length>=k);
    truth.push(v.at(-1));
  }
  for(let mask=0;mask<truth.length;mask++) {
    assignments++;
    let minimal=truth[mask];
    const factors=p.map((q,j)=>mask&(1<<j)?q:1-q);
    if(truth[mask]) failure+=factors.reduce((a,b)=>a*b,1);
    for(let j=0;j<n;j++) {
      if(mask&(1<<j)) {if(truth[mask^(1<<j)]) minimal=false;}
      else if(!truth[mask] && truth[mask|(1<<j)])
        importance[j]+=factors.reduce((a,b,k)=>j===k?a:a*b,1);
    }
    if(minimal) reference.push(mask);
  }
  assert.deepEqual(found.sort((a,b)=>a-b),reference);
  const summary=z.page(selected);
  assert.equal(summary.total,String(reference.length));
  for(const {size,count} of summary.sizes) assert.equal(count,String(reference.filter(x=>order(x)===size).length));
  cutsets+=reference.length;
  derivatives+=n;
  maxDelta=Math.max(maxDelta,Math.abs(failure-measured.risk[selected]),Math.abs(1-failure-measured.success),
    ...importance.map((value,k)=>Math.abs(value-measured.sensitivity[k])));
  assert(maxDelta<1e-11);
  results.push({n,p,specs,fixed:[...fixed],failure,reference,importance});
}
const big=new Decisions();
const large=big.threshold(Array.from({length:128},(_,i)=>big.event(i)),64);
const sets=new MinimalSets(big).page(large,1250000,3);
let expected=1n;
for(let i=1n;i<=64n;i++) expected=expected*(64n+i)/i;
assert.equal(sets.total,String(expected));
assert(sets.rows.every(row=>row.length===64 && new Set(row).size===64));
const report={seed:33731,runs,assignments,cutsets,derivatives,maxDelta,digest:digest(results),
  stress:{variables:128,threshold:64,decisions:big.nodes.length-2,family:sets.nodes,total:sets.total,offset:sets.offset,sample:digest(sets.rows)}};
console.log(JSON.stringify(report,null,2));
