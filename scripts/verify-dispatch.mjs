// Exhaustive small games. Enumerate all subsets of complete strings and
// keep only those closed under every outside choice at each visited prefix.
// This oracle never calls the recursive game solver to construct an answer.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {decide,retained,authority,blockers,boundary}=load("@/domain/studio/schedules/authority.ts");
const {walk,strategy}=load("@/domain/studio/schedules/strategy.ts");
const range=n=>Array.from({length:n},(_,i)=>i);
const sum=ar=>ar.reduce((a,b)=>a+b,0);
const bit=k=>1<<k;
const bits=n=>n.toString(2).replaceAll("0","").length;
function oracle(width,depth) {
 const n=width**depth, all=bit(n);
 const masks=range(bit(depth)).map(i=>range(depth).filter(j=>i&bit(j)).map(k=>k+1));
 const layers=range(depth).map(k=>range(width**k).map(prefix=>
  range(width).map(lane=>sum(range(n).map(i=> i%width**(k+1)===prefix+lane*width**k?bit(i):0)))));
 const answers=masks.map(turns=>{
   const rules=layers.filter((_,k)=>!turns.includes(k+1)).flat();
   const best=new Uint16Array(all);
   for(let permitted=0;permitted<all;permitted++) {
    if(rules.every(groups=>groups.every(x=>x&permitted)||groups.every(x=>!(x&permitted))))best[permitted]=permitted;
   }
   // Union over every closed subset is the most permissive response.
   for(let digit=0;digit<n;digit++)for(let allowed=1;allowed<all;allowed++)
    if(allowed&bit(digit))best[allowed]|=best[allowed^bit(digit)];
   return best;
 });
 const words=range(n).map(i=>range(depth).map(k=>Math.floor(i/width**k)%width));
 return {n,depth,width,masks,answers,words};
}
function exhaustive(width,depth,arity) {
 const {n,masks,answers,words}=oracle(width,depth);
 const cases=arity**n;
 let won=0,lost=0,unknown=0,folded=0,prefixes=0,witnesses=0;
 for(let ordinal=0;ordinal<cases;ordinal++){
  const outcomes=range(n).map(i=>["fail","pass","unknown"][Math.floor(ordinal/(arity**i))%arity]);
  const g={fixed:[],width,slots:depth,outcomes};
  const mask=x=>x.reduce((m,i)=>m|bit(i),0);
  const pass=mask(range(n).filter(i=>outcomes[i]==="pass"));
  const maybe=mask(range(n).filter(i=>outcomes[i]!=="fail"));
  const options=authority(g);
  const refs=masks.map((_,i)=>answers[i][pass]);
  const frontier=refs.map((x,i)=>x&&!refs.some((y,j)=>{
     const dx=masks[i].length-masks[j].length,dy=bits(y)-bits(x);
     return dx>=0&&dy>=0&&dx+dy>0;
  }));
  for(const [i,t] of masks.entries()){
   const gold=refs[i];
   const hopeful=answers[i][maybe];
   const opt=options.options[i];
   assert.equal(!!frontier[i],options.frontier.includes(opt));
   assert.equal(opt.kept,bits(gold));
   assert.equal(opt.possible,bits(hopeful));
   assert.equal(opt.status,gold?"pass":hopeful?"unknown":"fail");
   const p=decide(g,t);
   assert.equal(mask(retained(p)),gold);
   if(!gold) {
     if(hopeful)unknown++;else lost++;
     const blocked=blockers(p);
     witnesses+=blocked.length;
     // A counterstrategy must cover each dispatch option regardless of
     // its choice, while all the exhibited leaves refute the claim.
     assert.ok(blocked.every(index=>!((hopeful?pass:maybe)&bit(index))));
     assert.ok(blocked.length>0);
     for(let l=0;l<depth;l++)for(const k of blocked){
      const past=blocked.filter(j=>k%width**l===j%width**l);
      assert.equal(new Set(past.map(j=>words[j][l])).size,t.includes(l+1)?width:1);
     }
     continue;
   }
   won++;
   const m=strategy(p);
   const languages=new Set();
   const states=new Set();
   for(let k=0;k<n;k++) {
     const row=words[k],kept=!!(gold&bit(k));
     assert.equal(walk(m,row)?.owner==="done",kept);
     if(n<16)assert.equal(!!boundary(p,k).kept,kept);
     if(!kept)continue;
     for(let h=0;h<=row.length;h++){
       const prefix=row.slice(0,h);
       const expected=range(n).filter(j=>(bit(j)&gold)&&k%width**h===j%width**h)
         .map(j=>words[j].slice(h).join("")).join("|");
       const pos=walk(m,prefix);
       languages.add(expected);
       states.add(pos.id);
       if(pos.owner==="outside")assert.ok(pos.next.every(x=>x!==null));
     }
   }
   assert.equal(languages.size,m.states.length);
   assert.equal(states.size,m.states.length);
   folded+=m.states.length;
   prefixes+=m.prefixes;
  }
 }
 return {width,depth,arity,cases,games:cases*masks.length,won,lost,unknown,folded,prefixes,witnesses};
}
const checks=[];
for(const args of [[2,3,3],[3,2,3],[4,2,2],[2,4,2]]){
 const row=exhaustive(...args);
 checks.push(row);
 console.error(JSON.stringify(row));
}
// Measure the end-to-end bound independently of progress ranks or their
// projection. Remove waiting and accepting states. The residual graph must
// be a DAG. Every response starts at an outside request and ends on the
// first edge to an accepting state. Include both edges in the distance.
const mod=key=>load("@/domain/studio/"+key);
const {assemble}=mod("assemble"),{example}=mod("examples"),{explore}=mod("states");
const {startingOrders}=mod("schedules/seed"),{study}=mod("study"),{dispatch}=mod("schedules/dispatch");
const {coordinatePolicy}=mod("schedules/coordination"),{rehearsePolicy}=mod("schedules/rehearse");
function independent(book,slot) {
 const g=explore(assemble(book));
 assert.ok(g.ok&&g.complete);
 const r=g.network.regions.find(t=>t.path===slot);
 const states=g.nodes.map(t=>r.states[t.state[r.index]]);
 const active=i=>states[i].id!=="waiting"&&!states[i].terminal;
 const degree=g.nodes.map(()=>0),dist=degree.slice();
 const choices=id=>id.startsWith(slot+".");
 let arms=0,exits=0,count=0,bound=0;
 for(const {from,to,action} of g.edges){
   if(active(from)){
     assert.notEqual(states[to].id,"waiting");
     if(active(to))degree[to]++;
   } else if(active(to)){
     assert.equal(states[from].id,"waiting");
     const a=g.network.actions[action];
     assert.equal(a.id,slot+".begin");
     assert.equal(a.external,true);
     dist[to]=1;
     arms++;
   } else assert.equal(states[from],states[to]);
 }
 const queue=[];
 for(const [i,n] of g.nodes.entries())if(active(i)){
   count++;
   assert.ok(n.out.some(e=>choices(g.network.actions[e.action].id)));
   if(degree[i]===0)queue.push(i);
 }
 for(const i of queue){
   assert.ok(dist[i]>0);
   for(const {to} of g.nodes[i].out){
     if(!active(to)) {bound=Math.max(bound,1+dist[i]);exits++;continue;}
     dist[to]=Math.max(dist[to],dist[i]+1);
     if(--degree[to]===0)queue.push(to);
   }
 }
 assert.equal(queue.length,count);
 assert.ok(bound>0);
 return {active:count,arms,exits,bound};
}
const replays=[];
for(const name of ["shifts","bursts"]) {
 const a=assemble(example(name)),data=study(a,startingOrders(a));
 for(const candidate of [1,0]) {
   const first=dispatch(data,candidate);
   const controls=name==="shifts"&&candidate===1?first.plan.frontier.map(o=>o.turns):[first.control];
   for(const control of controls) {
     const d=dispatch(data,candidate,{control}),index=Math.min(...retained(d.root));
     const {verdict:before}=rehearsePolicy(a,data,d,index);
     assert.equal(before.verified,false);
     for(const mode of candidate===1?["preserve","direct"]:["preserve"]) {
       const {book,verdict:v}=coordinatePolicy(a,data,d,index,mode);
       assert.equal(!!book,candidate===1&&(name==="shifts"||mode==="preserve"));
       const independentCheck=book?independent(book,v.path):undefined;
       if(book) {
         assert.equal(independentCheck.bound,v.proof.returnWithin);
         assert.equal(v.replay.runs,d.root.kept*(d.paired?2:1));
         assert.equal(v.replay.named.length,a.book.scenarios.length);
         assert.ok(v.replay.values>0);
         assert.equal(v.replay.required,data.spec.schedules.required?.length??0);
       }
       replays.push({name,candidate,control,mode,kept:d.root.kept,states:d.machine.states.length,
        before:before.states,beforeComplete:before.complete,unresolved:before.unresolved,status:v.status,reason:v.reason,
        counter:v.counter,after:v.after?.states,guards:v.proof?.guards,cuts:v.proof?.cuts,independentCheck,replay:v.replay});
     }
   }
 }
}
console.log(JSON.stringify({checks,replays},null,2));
