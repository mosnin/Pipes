// Independent bounded oracle. Enumerate full local orders, then discard
// losing subtrees directly from the set of feasible global histories.
import {createJiti} from "jiti";
import assert from "node:assert/strict";
import {resolve} from "node:path";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {synthesize,options}=load("@/domain/cloud/coordinated/game");
const {trace,obstruction,measure,advance,begin}=load("@/domain/cloud/coordinated/play");
const range=n=>Array.from({length:n},(_,i)=>i);
let seed=628311;
const pick=n=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>6)%n;
const copy=(i,t)=>({...t,id:"cell"+i,tasks:t.tasks.map((_,j)=>"cell"+i+"turn"+(j+1))});
const press={control:[2,3],fixed:[],start:1,amounts:[4,2],tasks:range(4),orders:[5,6,7,13,14,15]};
const fleet=n=>range(n).map(i=>copy(i,{...press,start:i<n/2?1:2}));
function language(c){
  return c.orders.map(i=>c.tasks.map((_,t)=>t<c.fixed.length?c.fixed[t]:
    Math.floor(i/c.amounts.length**(t-c.fixed.length))%c.amounts.length));
}
function all(tracks,cap,mode){
  const rows=tracks.map(language);
  const schedule=[];
  for(let slot=1;slot<37;slot++)for(const dispatch of (mode==="prior"?[true,false]:[false,true])){
    tracks.forEach((t,i)=>{
      const k=slot-t.start;
      if(k>=0&&k<t.tasks.length&&t.control.includes(k+1)===dispatch)
        schedule.push({id:t.tasks[k],slot,i,k,dispatch});
    });
  }
  const feasible=[],count=rows.reduce((n,r)=>n*r.length,1);
  const loads=range(schedule.at(-1).slot).fill(0);
  function add(i,orders){
    if(i===rows.length){
      feasible.push({path:schedule.map(m=>orders[m.i][m.k]),loads:loads.slice()});
      return;
    }
    const t=tracks[i];
    for(const word of rows[i]){
      const inc=(factor)=>word.forEach((lane,k)=>{loads[t.start-1+k]+=factor*t.amounts[lane];});
      inc(1);
      if(Math.max(...loads)<=cap)add(i+1,[...orders,word]);
      inc(-1);
    }
  }
  add(0,[]);
  function remove(paths,k) {
    if(k===schedule.length||!paths.length)return paths;
    const m=schedule[k],t=tracks[m.i];
    const available=m.k<t.fixed.length?[t.fixed[m.k]]:range(t.amounts.length);
    const children=available.map(l=>remove(paths.filter(q=>q.path[k]===l),k+1));
    if(!m.dispatch&&children.some(r=>!r.length))return [];
    return children.flat();
  }
  return {schedule,count,screened:feasible.length,good:remove(feasible,0)};
}
const totals={analyses:0,orders:0,kept:0,screened:0,blocked:0,states:0,expanded:0,prefixes:0,partial:0,traceSets:0,blockedChoices:0,proofRows:0};
// Replay a counterstrategy without using the search graph. Reconstruct
// lanes for the actual occurrence from its local orders. Each responding
// position must cover all its legal children. Every leaf must overload.
function audit(proof,tracks,schedule,cap){
  assert(proof.complete);
  const children=Map.groupBy(proof.rows,r=>r.parent);
  const words=tracks.map(language);
  const seen=new Set();
  for(const [i,row] of proof.rows.entries())assert.equal(row.index,i);
  function check(parent,path){
    const list=children.get(parent)??[];
    const step=schedule[path.length];
    const local=path.filter((_,k)=>schedule[k].i===step.i);
    const amounts=tracks[step.i].amounts;
    const used=path.reduce((n,x,j)=>n+(schedule[j].slot===step.slot?tracks[schedule[j].i].amounts[x]:0),0);
    const choices=new Set(words[step.i].filter(w=>local.every((v,k)=>w[k]===v)).map(w=>w[step.k]));
    assert(choices.size);
    assert.equal(list.length,step.dispatch?choices.size:1);
    for(const r of list){
      assert(!seen.has(r.index));
      seen.add(r.index);
      assert.equal(r.move,path.length);
      assert(choices.delete(r.lane));
      assert.equal(r.load,used+amounts[r.lane]);
      assert.equal(r.over,Math.max(0,r.load-cap));
      if(r.over)assert(!children.has(r.index));
      else check(r.index,[...path,r.lane]);
    }
  }
  check(-1,proof.prefix);
  assert.equal(seen.size,proof.rows.length);
  totals.proofRows+=seen.size;
}
function verify(tracks,cap,mode){
  const {schedule,count,screened,good}=all(tracks,cap,mode);
  const g=synthesize(tracks,cap,mode);
  const full=synthesize(tracks,cap,mode,8192,false);
  assert.notEqual(g.status,"incomplete");
  assert.notEqual(full.status,"incomplete");
  assert.equal(g.root.kept,BigInt(good.length));
  assert.equal(g.root.screened,BigInt(screened));
  assert.equal(full.root.kept,g.root.kept);
  assert.equal(full.root.screened,g.root.screened);
  assert.deepEqual(full.root.peaks,g.root.peaks);
  assert(g.states<=full.states);
  assert.deepEqual(g.moves.map(m=>m.id),schedule.map(m=>m.id));
  totals.analyses++;totals.orders+=count;totals.kept+=good.length;totals.screened+=screened;
  totals.states+=g.states;totals.expanded+=full.states;
  if(!good.length){
    totals.blocked++;
    const proof=obstruction(g,[],4096);
    audit(proof,tracks,schedule,cap);
    return 0;
  }
  function check(h){
    const filtered=good.filter(r=>[...h].every(([i,x])=>r.path[i]===x));
    const p=measure(g,new Map([...h].map(([i,x])=>[schedule[i].id,x])));
    assert.equal(p.remaining,String(filtered.length));
    assert.equal(p.reported,h.size);
    const maxima=p.slots.map((_,i)=>Math.max(...filtered.map(t=>t.loads[i])));
    assert.deepEqual(p.slots.map(s=>s.possible),maxima);
    if(!h.size)assert.deepEqual(g.root.peaks,maxima);
    totals.prefixes++;
  }
  const paths=new Set(good.map(r=>r.path.join("")));
  const visit=(s,p)=>{
    if(p.length===schedule.length) {
      assert(paths.delete(p.join("")));
      return;
    }
    for(const e of options(g,s.node,s.local)){
      if(e.next?.kept)visit(advance(g,s,e),[...p,e.lane]);
      else if(e.next){
        const proof=obstruction(g,[...p,e.lane],4096);
        audit(proof,tracks,schedule,cap);
        totals.blockedChoices++;
      }
    }
  };
  visit(begin(g),[]);
  assert(!paths.size);
  totals.traceSets++;
  check(new Map());
  for(let j=0;j<Math.min(good.length,3);j++){
    const path=good[pick(good.length)].path;
    assert.deepEqual(trace(g,path).map(m=>m.lane),path);
    const h=new Map();
    for(const wave of new Set(g.moves.map(m=>m.wave))){
      const at=range(path.length).filter(k=>g.moves[k].wave===wave);
      for(const k of at.reverse()){
        h.set(k,path[k]);
        check(h);
        if(k!==at.at(-1))totals.partial++;
      }
    }
  }
  return good.length;
}
function random(){
  const width=2+pick(3),n=1+pick(width===2?3:2);
  const fixed=range(pick(3)).map(()=>pick(width));
  const tasks=range(n+fixed.length);
  const control=range(n).filter(()=>pick(2)).map(k=>k+1+fixed.length);
  function make(i){
    if(i===n)return [0];
    const free=control.includes(i+1+fixed.length);
    const allowed=free?range(width).filter(()=>pick(2)):range(width);
    if(!allowed.length)allowed.push(pick(width));
    return allowed.flatMap(k=>make(i+1).map(order=>order*width+k));
  }
  return {start:1+pick(4),fixed,tasks,amounts:range(width).map(()=>pick(6)),control,orders:make(0).sort((a,b)=>a-b)};
}
const plant=[];
for(const cap of [10,12,14,16]){
  const tracks=fleet(4);
  const prior=verify(tracks,cap,"prior"),current=verify(tracks,cap,"current");
  plant.push({cap,screened:Number(synthesize(tracks,cap,"prior").root.screened),prior,current});
}
for(let i=0;i<1250;i++){
  const prototype=random(),other=random();
  const tracks=range(2+pick(3)).map(j=>copy(j,(i%2&&j===1)||j===3?other:prototype));
  if(tracks.reduce((n,t)=>n*t.orders.length,1)>1600){i--;continue;}
  const cap=pick(tracks.length*5+1);
  assert(verify(tracks,cap,"prior")<=verify(tracks,cap,"current"));
}
const large=[];
for(const mode of ["prior","current"]) {
  const tracks=fleet(20);
  const r=synthesize(tracks,70,mode);
  assert.equal(r.status,"fits");
  assert.equal(synthesize(tracks,70,mode,8192,false).status,"incomplete");
  const histories=trace(r,[]);
  assert.equal(measure(r,new Map(histories.map(m=>[m.id,m.lane]))).remaining,"1");
  large.push({mode,states:r.states,transitions:r.transitions,kept:String(r.root.kept),load:r.root.peaks});
}
console.log(JSON.stringify({scope:"Synthetic independent inputs, fixed starts and declared amounts.",...totals,plant,large},null,2));
