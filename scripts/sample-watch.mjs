// node scripts/sample-watch.mjs | python3 -B scripts/challenge-watch.py
import { createJiti } from "jiti";
import { resolve } from "node:path";
const j = createJiti(import.meta.url, {alias:{"@":resolve("src")}});
const {check}=j("@/domain/studio/watch/check");

let seed=3487;
const draw=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n);};
function test(n,raw,owned,target,hazard=0,stop=0){
  const m=raw.length/n;
  const actions=Array.from({length:m},(_,i)=>i).map(i=>({id:"a"+i,external:!!(owned&(1<<i))}));
  function position(s){
    const out=[];
    for(let i=0;i<m;i++){
      const val=raw[(s*m)+i];
      if(val)out.push({action:i,to:val-1});
    }
    return {out,terminal:!!(stop&(1<<s)),goal:!!(target&(1<<s)),unsafe:!!(hazard&(1<<s))};
  }
  const positions=Array.from({length:n},(_,i)=>position(i));
  const p={positions,actions,fields:["register"],values:positions.map((_,i)=>[String(i)])};
  const views=[{events:[],fields:[]},{events:actions.filter(a=>a.external).slice(0,1).map(a=>a.id),fields:[]},{events:[],fields:p.fields}];
  const bits=views.map(v=>{
    const x=check(p,v);
    if(x.status==="unknown")throw new Error("Unexpected truncation");
    return Number(x.status==="ready");
  });
  if(bits[0]>bits[1]||bits[1]>bits[2])throw new Error("An extra reading should not lose a guarantee");
  console.log([n,raw.join(""),owned,target,hazard,stop,bits.join("")].join(" "));
}
for(let i=0;i<729;i++){
  const raw=Array.from({length:6},(_,k)=>Math.floor(i/3**k)%3);
  for(let x=0;x<8;x++)for(let y=0;y<4;y++)test(2,raw,x,y);
}
for(let i=0;i<4096;i++){
  const n=3+draw(3);
  test(n,Array.from({length:n*3},()=>draw(n+1)),draw(8),draw(1<<n),draw(3)?0:draw(1<<n),draw(3)?0:draw(1<<n));
}
// With more than two outside IDs a single named event can be insufficient.
for(let i=0;i<8192;i++){
  const n=3+draw(4),m=4+draw(3);
  test(n,Array.from({length:n*m},()=>draw(n+1)),draw(1<<m),draw(1<<n),draw(4)?0:draw(1<<n),draw(4)?0:draw(1<<n));
}
