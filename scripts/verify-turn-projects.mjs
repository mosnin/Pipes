// Independent enumeration of approved schedules through the actual
// receipt, lease and review runtime. Run from the Fabric1 checkout.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const cloud=path=>load("@/domain/cloud/"+path),studio=path=>load("@/domain/studio/"+path);
const {composeSystems,ports}=cloud("hierarchy");
const {turnSequence}=cloud("turns");
const {turnPlan,tableFor}=cloud("turn-plan");
const {turnLog}=cloud("turn-log");
const {packet}=cloud("records");
const {startProject,transition,finalize}=cloud("runtime");
const actor={type:"user",id:"reviewer"};
const ref=n=>"bp_"+n.toString(16).padStart(32,"0");
const key="prj_"+"4".repeat(32);
const make=(plan,n,spec={})=>({state:"published",plan,id:ref(n),pins:{},...spec});
function layered(v,n,k){
  const parts=Array.from({length:n},(_,i)=>({id:"unit"+i,version:v.id}));
  const data=composeSystems({name:"Plant",goal:"Release reviewed records",
    wiring:{parts},policy:{parallelism:32,budgetMicros:5_000_000}},[v]);
  return make(data.plan,k,data);
}
function family(name){
  const a=studio("assemble").assemble(studio("examples").example(name));
  const data=studio("study").study(a,studio("schedules/seed").startingOrders(a));
  const d=studio("schedules/dispatch").dispatch(data,1);
  const release={id:"source",book:a.book};
  const table=tableFor({study:data,release:release.id},release,d);
  return {table,plan:turnPlan(table)};
}
const num=letters=>[...letters].reduce((s,c,i)=>s+("ABCD".indexOf(c)<<i),0);
const press=family("shifts"),fleet=family("bursts");
const marks={accepted:0,released:0,rejected:0};
const user={at:10,actor};
function run(p,plan,command,who=actor) {
  const event=transition(p,command,{at:10,plan,actor:who});
  finalize(p,plan,[],10);
  return event;
}
function start(plan){
  return startProject({version:ref(3),input:"Future demands",id:key},{...user,plan});
}
function paths({plan,table}){
  // A suffix is viable iff at least one controlled action works or
  // every possible outside action works. Work backwards from truth rows.
  const letters=table.lanes.map((_,i)=>"ABCD"[i]);
  const prefixes=new Map();
  const prefix=table.fixed.map(i=>letters[i]).join("");
  function viable(word){
    if(word.length===table.slots)return table.outcomes[num(word.slice(prefix.length))]==="pass"?[word]:[];
    const options=letters.map(l=>viable(word+l));
    if(!table.control.includes(word.length+1)&&options.some(a=>a.length===0))return [];
    prefixes.set(word,options.map(a=>a.length));
    return options.flat();
  }
  const expected=viable(prefix);
  const ok=[];
  function inspect(p,index){
    const t=plan.tasks[index],identity={type:"agent",id:t.role};
    assert.equal(run(p,plan,{op:"claim",taskId:t.id,turn:true,leaseSeconds:30},identity).type,"claimed");
    const w=packet(p,plan,t.id);
    const {prefix,choices,ticket}=w.turn;
    const counts=prefixes.get(prefix);
    for(let lane=0;lane<letters.length;lane++){
      const child=structuredClone(p);
      const result=JSON.stringify({ticket,lane,evidence:"item_"+index});
      const act=()=>run(child,plan,{op:"report",attempt:1,taskId:t.id,success:true,costMicros:1,result},identity);
      const choice=choices.find(c=>c.lane===lane);
      assert.equal(choice?.kept??0,counts[lane]);
      if(!counts[lane]){
        assert.throws(act,/streams/);
        assert.deepEqual(child,p);
        marks.rejected++;
        continue;
      }
      assert.equal(act().type,"completed");
      marks.accepted++;
      if(index+1<table.slots){inspect(child,index+1);continue;}
      assert.equal(child.work.transcript?.result,undefined);
      run(child,plan,{op:"decide",taskId:"review",approve:true,result:"Reviewed"});
      assert.equal(child.state,"completed");
      const {order,sequence}=JSON.parse(child.work.transcript.result);
      assert.equal(order,num(sequence));
      assert.equal(table.outcomes[order],"pass");
      marks.released++;
      ok.push(sequence);
    }
  }
  inspect(start(plan),0);
  assert.deepEqual(ok.sort(),expected.sort());
  return ok;
}
const retained=paths(press),services=paths(fleet);
assert.deepEqual(retained,["ABBA","ABBB","BABA","BABB","BBBA","BBBB"]);
assert.equal(services.length,64);
const cell=make(press.plan,1),plant=layered(cell,2,2),group=layered(plant,2,3);
function configure({plan,hierarchy}) {
  const starts=ports(plan).inputs;
  const units=starts.map(id=>turnSequence(plan,plan.tasks.find(t=>t.id===id)));
  assert.equal(new Set(units.map(u=>u.output.id)).size,units.length);
  let reports=0,gates=0,completed=0,declined=0;
  const requests=new Set();
  const agents=[{type:"agent",id:"red"},{type:"agent",id:"blue"}];
  function trial(orders,seed,reject=-1){
    const p=start(plan);
    const n=orders.length,rotation=Array.from({length:n},(_,i)=>i);
    assert.equal(units.length,n);
    for(let k=0;k<4;k++){
      // Open the whole wave before any reports, rotate the first actor
      // each time and submit results in reverse order.
      rotation.push(rotation.shift());
      const wave=rotation.map(i=>{
        const task=units[i].tasks[k],id=task.id;
        const who=agents[(i+Number(k===1||k===2)+seed)%2];
        const op={op:"claim",taskId:id,turn:true,leaseSeconds:60};
        if(k>0)assert.equal(run(p,plan,op,agents[1-agents.indexOf(who)]).type,"idle");
        assert.equal(run(p,plan,op,who).type,"claimed");
        const w=packet(p,plan,id,hierarchy);
        assert.equal(w.turn.prefix,orders[i].slice(0,k));
        assert.equal(w.turn.turn,k+1);
        if(k===1||k===2)assert.equal(w.input,"");
        const result=JSON.stringify({ticket:w.turn.ticket,lane:"AB".indexOf(orders[i][k]),evidence:"ref_"+k});
        return ()=>run(p,plan,{op:"report",taskId:id,attempt:1,success:true,result,costMicros:1},who);
      });
      for(const send of wave.reverse()){assert.equal(send().type,"completed");reports++;}
    }
    assert.equal(units.every(u=>!p.work[u.output.id].result),true);
    for(let k=0;k<n;k++){
      const i=(seed+k)%n,{review,output}=units[i];
      const approve=reject!==i;
      run(p,plan,{op:"decide",taskId:review.id,approve,result:approve?"Checked":"Unverified"});
      gates++;
      const log=turnLog(plan,review,p);
      assert.equal(log.sequence,orders[i]);
      assert.equal(log.released,approve);
      if(!approve){
        assert.equal(p.state,"failed");
        assert.equal(units.filter(u=>p.work[u.output.id].result).length,k);
        declined++;
        return;
      }
      const result=JSON.parse(p.work[output.id].result);
      assert.equal(result.order,num(orders[i]));
      assert.equal(result.sequence,orders[i]);
      assert.equal(units.filter(u=>p.work[u.output.id].result).length,k+1);
    }
    assert.equal(p.state,"completed");
    requests.add(orders.map(s=>s[0]+s[3]).join(""));
    completed++;
  }
  return {trial,stats:()=>({instances:units.length,tasks:plan.tasks.length,frames:hierarchy.frames.length,
    completed,declined,requestPatterns:requests.size,reports,gates})};
}
const network=configure(group);
for(let i=0;i<retained.length**4;i++)network.trial(Array.from({length:4},(_,k)=>retained[Math.floor(i/6**k)%6]),i);
for(let i=0;i<16;i++)network.trial(retained.slice(0,4),Math.floor(i/4),i%4);
assert.equal(network.stats().requestPatterns,256);
const large=configure(layered(plant,10,4));
for(let i=0;i<24;i++)large.trial(Array.from({length:20},(_,k)=>retained[(i+k*k)%6]),i);
console.log(JSON.stringify({format:"fabric1.turn-tests.v1",scope:"In-memory synthetic schedule replay",
  single:{press:retained.length,fleet:services.length,...marks},twoPlants:network.stats(),tenPlants:large.stats()},null,2));
