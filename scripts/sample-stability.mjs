// Send the output to python3 scripts/challenge-stability.py.
// Deliberately includes singular, unstable and repeatedly coupled cases.
import {createJiti} from "jiti";
import {resolve} from "node:path";
const j=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {Budget}=j("@/domain/studio/stability/integer");
const {spectrum}=j("@/domain/studio/stability/linear");
const {decimal}=j("@/domain/studio/invariance/fraction");
const {regions}=j("@/domain/studio/stability/range");
let seed=78112;
const draw=k=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)%k
for(let i=0;i<1800;i++){
 const n=1+draw(i<420?5:8);
 const raw=Array.from({length:n},(_,r)=>Array.from({length:n},(_,j)=>draw(7)-3-(r===j&&i%2?2:0)))
 const a=raw.map(r=>r.map(decimal));
 const verdict=spectrum(a,new Budget())
 let b,range;
 if(i<420){
  b=a.map((r,k)=>r.map(()=>k<1+i%2?draw(9)-4:0))
  range=regions(a,b.map(r=>r.map(decimal)),decimal(-2),decimal(2),new Budget());
 }
 console.log(JSON.stringify({a:raw,b,range,verdict}))
}
