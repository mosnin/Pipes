// Independent energy balance and arrival order oracle for the live project engine.
// No network, account, current data, worker tokens or machine adapters are needed.
import {strict as assert} from "node:assert";
import {createJiti} from "jiti";
import {resolve} from "node:path";

const loader=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const get=key=>loader.import("../src/domain/"+key+".ts");
const {assemble}=await get("studio/assemble"),{snapshot}=await get("studio/release");
const {changeover,campusChanges,campusClock,campusTeam}=await get("studio/examples/changeover");
const {design,solve,packet}=await get("studio/transitions/run");
const {prepareClock}=await get("studio/arrival/clock"),{study,evidence}=await get("studio/arrival/simulation");
const {advise}=await get("studio/arrival/advice");
const {compileTimed}=await get("cloud/timed/compile"),{groups}=await get("cloud/timed/protocol");
const {historyFor}=await get("cloud/timed/ledger");
const {packet:taskPacket}=await get("cloud/records");
const {advanceClock,commandSchema,startProject}=await get("cloud/runtime");
const {applyCommand}=await get("cloud/transaction");
const a=assemble(changeover()),source=await snapshot(a);
const rule=campusTeam,clock=campusClock;
const d=design(a,{spec:campusChanges,rule}),r=solve(a,d),parent=await packet(a,d,r);
const s=prepareClock(a,r,clock);
const table=study(a,s),proof=await evidence(parent,table);
const input={source:source.id,preset:"changeover",expected:proof.digest,rule,clock};
const plan=await compileTimed(source,input),g=groups(plan)[0];

assert.deepEqual(g.program.stages.map(s=>s.jobs.map(j=>j.path)),["east","north","west"].map(n=>[n+".demand",n+".supply"]));
const worst=(times,until=8)=>{
  // Each demand or supply changes power by four kW. Each tick lasts 1/8 h.
  const energy=t=>12+times.reduce((n,at,j)=>n+(j%2?1:-1)*Math.max(0,t-at)/2,0);
  const levels=Array.from({length:until+1},(_,t)=>energy(t));
  return {margin:Math.min(...levels.map(q=>Math.min(q-4,20-q))),energy:levels.at(-1)};
};
const calendars=[2,3].flatMap(b=>[4,5,6].map(c=>[0,b,c]));
const team=[0,1].map(n=>({type:"agent",id:"team"+n}));
const reviewer={type:"user",id:"reviewer"};
const base={actor:reviewer,at:1000,plan};
let cases=0,passed=0,receipts=0,projects=0,decisions=0,weakest=Infinity,finish=0;
const histories=new Map();
for(let i=0;i<64;i++){
  const spans=Array.from({length:6},(_,j)=>1+((i>>(5-j))&1));
  const byRound=Array.from({length:3},(_,j)=>Math.max(...spans.slice(j*2,j*2+2)));
  const planned=[0,1+byRound[0],2+byRound[0]+byRound[1]];
  const timetable=calendars.findIndex(c=>JSON.stringify(c)===JSON.stringify(planned));
  for(const [z,ticks] of calendars.entries()){
    const times=spans.map((s,j)=>s+ticks[Math.floor(j/2)]);
    const model=worst(times);
    const valid=ticks[1]>=1+byRound[0]&&ticks[2]>=ticks[1]+1+byRound[1]&&
      Math.max(...times)<=8&&model.margin>=0&&model.energy>=10&&model.energy<=14;
    const cell=table.rows[z*64+i];
    assert.equal(cell.state,valid?"pass":"fail");
    if(valid){
      assert.equal(cell.end,model.energy);
      assert.equal(cell.value,model.margin);
      passed++;
    }
    cases++;
  }
  const times=spans.map((d,j)=>d+planned[Math.floor(j/2)]);
  const predicted=worst(times);
  weakest=Math.min(weakest,predicted.margin);
  finish=Math.max(finish,...times);
  // Every order of arrival of the two records in each of three rounds.
  const files=new Set();
  for(let order=0;order<8;order++){
    const p=startProject({id:"prj_"+String(i*8+order).padStart(32,"0"),version:"bp_"+"0".repeat(32),input:"Private"},base);
    const act=(actor,command)=>{
      const ctx={...base,actor};
      return applyCommand(p,commandSchema.parse(command),ctx,advanceClock(p,ctx));
    };
    for(const [index,stage] of g.stages.entries()){
      const issued=planned[index];
      const ready=stage.members.map((m,j)=>{
        const claim=act(team[j],{op:"claim",timed:true,readOnly:true,leaseSeconds:120,taskId:m.id});
        assert.equal(claim.type,"claimed");
        const {timed:q,inputs,input}=taskPacket(p,plan,m.id);
        assert.equal(input,"");assert.deepEqual(inputs,[]);
        assert.equal(q.issued,issued);
        assert.equal(q.value,12);assert.equal(q.external_action_authorized,false);
        return ()=>act(team[j],{op:"report",taskId:m.id,success:true,costMicros:12,attempt:claim.attempt,
          result:JSON.stringify({evidence:"sample_"+m.id,ticket:q.ticket,unit:q.unit,value:12,issued,arrived:times[2*index+j]})});
      });
      if(order>>index&1)ready.reverse();
      for(const submit of ready){
        assert.equal(submit().type,"completed");receipts++;
      }
      const checked=index===2?8:issued+byRound[index]+1;
      const record={evidence:"review_"+index,checked,reading:worst(times,checked).margin,unit:"kwh",
        ...(index===2&&{handoff:{value:predicted.energy,unit:"kwh"}})};
      const review=act(reviewer,{op:"decide",approve:true,taskId:stage.review.id,result:JSON.stringify(record)});
      assert.equal(review.type,"approved");
      const history=historyFor(plan,p,g.review.id);
      const reply=advise(parent,s,proof,history);
      assert.equal(reply.basis,"records");
      assert.equal(reply.external_action_authorized,false);
      assert.equal(reply.remaining,4**(2-index));
      const key=JSON.stringify(spans.slice(0,(index+1)*2));
      if(index===2){
        assert.equal(reply.status,"complete");
        assert.deepEqual(reply.match,{world:i,plan:timetable,handoff:{observed:predicted.energy,modeled:predicted.energy,unit:"kwh"}});
        files.add(JSON.stringify(history));
      }else{
        assert.equal(reply.tick,planned[index+1]);
        if(histories.has(key))assert.equal(histories.get(key),reply.tick);
        histories.set(key,reply.tick);
        assert.equal(reply.status,"due");
      }
      decisions++;
    }
    assert.equal(p.state,"completed");
    projects++;
  }
  assert.equal(files.size,1);
}
assert.equal(g.program.score,weakest);
assert.equal(g.program.finish,finish);
assert.deepEqual({cases,passed,receipts,projects,decisions,prefixes:histories.size,weakest,finish},
  {cases:384,passed:116,receipts:3072,projects:512,decisions:1536,prefixes:20,weakest:6.5,finish:8});
console.log(JSON.stringify({cases,passed,receipts,projects,decisions,prefixes:histories.size,weakest,finish,digest:proof.digest}));
