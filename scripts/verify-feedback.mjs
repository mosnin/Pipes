// Exercise the actual scheduler against an independent finite trace model,
// then send each reachable route's cost and retry assumptions to Systems Pro.
// SYSTEMS_PRO=../systems-pro LEAN=lean node scripts/verify-feedback.mjs
import {strict as assert} from "node:assert";
import {createJiti} from "jiti";
import {resolve} from "node:path";
import {spawnSync} from "node:child_process";
const get=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {planOf}=get("@/domain/cloud/plan");
const {startProject,status,capacity}=get("@/domain/cloud/runtime");
const {applyCommand}=get("@/domain/cloud/transaction");
const {feedbackLedger}=get("@/domain/cloud/feedback-log");
const {refineSystems,feedbackCosts}=get("@/domain/cloud/feedback");
const {packet}=get("@/domain/cloud/records");
const {assessEnvelope,proObligations}=get("@/domain/cloud/envelope");
const repo=process.env.SYSTEMS_PRO;
assert.ok(repo,"Set SYSTEMS_PRO to a reviewed checkout.");
const pin="2a43ecd143eb8410d6435496d3a6e59139937e8f";
const git=(...args)=>spawnSync("git",["-C",repo,...args],{encoding:"utf8"});
const rev=git("rev-parse","HEAD").stdout.trim();
assert.equal(rev,pin,"Use the Systems Pro revision from the recorded check.");
assert.equal(git("diff","--quiet","HEAD","--","scripts/compose.py").status,0);
const id=i=>"bp_"+i.toString(16).padStart(32,"0");

const lean=process.env.LEAN??"lean";
const proof=spawnSync(lean,["kernels/feedback/Feedback.lean"],{encoding:"utf8",timeout:60000});
assert.equal(proof.status,0,proof.stdout+proof.stderr);
const policy={attempts:2,budgetMicros:60000,deadlineMs:600000,target:.9};
const goal="Measure one accepted answer";
const team=(n,name,costMicros)=>({id:id(n),state:"published",pins:{},plan:planOf({name,goal,policy,
  tasks:[{id:name,title:name,role:name,costMicros,durationMs:25,failureRate:0}]})});
const make=team(1,"author",1800),judge=team(2,"assessor",1200);
const bind=(v,k)=>({version:v.id,input:k,output:k});
const cases=[],counts={traces:0,accepted:0,exhausted:0,invalid:0,claims:0,retries:0,refused:0};
for(let rounds=1;rounds<=8;rounds++){
  const {plan,hierarchy}=refineSystems({name:"Review",goal,policy,
    feedback:{rounds,build:bind(make,"author"),review:bind(judge,"assessor"),accept:{field:"score",op:"gte",value:80}}},[make,judge]);
  assert.deepEqual(feedbackCosts(plan),Array.from({length:rounds},(_,i)=>({first:(i+1)*3000,reserve:(i+1)*6000})));
  for(const limits of [{budgetMicros:2800},{leases:5},{leases:16,budgetMicros:24000},{budgetMicros:48000,leases:32}]){
    const report=assessEnvelope(plan,hierarchy,limits);
    assert.equal(report.total,rounds);
    for(const path of report.paths)for(const basis of ["initial","reserve"]){
      const expected=path[basis];
      const record=proObligations(plan,id(rounds+2),limits,path.path,basis);
      const {budgetMicros,leases,reviews,actions}=expected.total;
      const multiplier=path.path*(basis==="initial"?1:2);
      assert.equal(budgetMicros,3000*multiplier);
      assert.equal(leases,2*multiplier);
      const resource={usd_micros:budgetMicros,leases,human_reviews:reviews,external_actions:actions};
      const totals=Object.fromEntries(Object.keys(record.limits).map(k=>[k,resource[k]]));
      cases.push({record,totals,ok:expected.ok,jointOnly:expected.jointOnly});
    }
  }
  // The reference knows only the list of readings. Labels 0/1/2 mean
  // below the cutoff, exactly on it, and an unreadable result, respectively.
  for(let code=0;code<3**rounds;code++){
    const readings=Array.from({length:rounds},(_,i)=>Math.floor(code/(3**i))%3);
    const first=readings.findIndex(r=>r!==0);
    const n=first<0?rounds:first+1;
    const end=first<0?"exhausted":readings[first]===1?"accepted":"invalid";
    const values=readings.map((r,i)=>r===0?'{"score":79}':r===1?'{"score":80}':
      ['{}','{"score":"80"}','{"score":79,"score":80}','failed','{"score":1e309}'][(i+code)%5]);
    counts.traces++;counts[end]++;
    const clock={at:100,actor:{id:"origin",type:"user"},plan};
    const p=startProject({id:"p",version:id(rounds+2),input:"Specimen"},clock);
    let cost=0;
    for(let i=0;i<2*n;i++){
      const tasks=status(p,plan,clock.at).ready;
      assert.equal(tasks.length,1);
      const reviewer=i%2===1, k=Math.floor(i/2);
      const taskId=tasks[0], actor=reviewer?"auditor":"writer";
      const retry=(code+i*7)%11===0;
      if(i>0){
        clock.actor={type:"agent",id:reviewer?"writer":"auditor"};
        assert.equal(applyCommand(p,{op:"claim",readOnly:true,taskId,leaseSeconds:60},clock,[]).type,"idle");
        counts.refused++;
      }
      for(let att=1;att<=(retry?2:1);att++){
        clock.actor={type:"agent",id:actor};
        const claim=applyCommand(p,{op:"claim",readOnly:true,taskId,leaseSeconds:60},clock,[]);
        assert.equal(claim.type,"claimed"); counts.claims++;
        const work=packet(p,plan,taskId,hierarchy);
        assert.equal(work.feedback[0].round,k+1);
        assert.deepEqual(work.inputs.map(w=>w.output),reviewer?["answer-"+k]:k?["answer-"+(k-1),values[k-1]]:[]);
        const success=att===2||!retry;
        if(!success)counts.retries++;
        const result=success?(reviewer?values[k]:"answer-"+k):"timed out";
        const charge=success?(reviewer?920:1310):120;
        clock.at+=15;
        applyCommand(p,{op:"report",taskId,attempt:att,result,success,costMicros:charge},clock,[]);
        cost+=charge;
      }
    }
    const ledger=feedbackLedger(hierarchy,p);
    assert.equal(ledger.steps[n-1].state,end);
    assert.equal(ledger.delivered,end==="accepted");
    assert.equal(p.state,end==="accepted"?"completed":"failed");
    assert.equal(p.work[ledger.output].result,end==="accepted"?"answer-"+(n-1):undefined);
    assert.equal(capacity(p,plan).spent,cost);
    assert.equal(capacity(p,plan).reserved,0);
    assert.equal(ledger.steps.reduce((sum,s)=>sum+s.costMicros,0),cost);
  }
}
const python=`
import sys,json,importlib.util
s=importlib.util.spec_from_file_location('systems',sys.argv[1])
m=importlib.util.module_from_spec(s)
s.loader.exec_module(m)
cases=json.load(sys.stdin)
for case in cases:
    doc=case['record']
    result=m.evaluate(doc)
    assert result['external_action_authorized'] is False
    assert result['details']['combined']['known_demand']==case['totals'],doc['case']
    assert (result['status']=='review')==case['ok'],doc['case']
    joint=not case['ok'] and all(item['status']=='review' for item in result['details']['nodes'].values())
    assert joint==case['jointOnly'],doc['case']
print(len(cases))
`;
const checked=spawnSync("python3",["-I","-B","-c",python,resolve(repo,"scripts/compose.py")],{
  encoding:"utf8",input:JSON.stringify(cases),maxBuffer:8192000});
assert.equal(checked.status,0,checked.stderr);
assert.equal(Number(checked.stdout.trim()),cases.length);

assert.equal(cases.length,288);
assert.equal(counts.traces,9840);
console.log(JSON.stringify({synthetic:true,...counts,systemsPro:rev,obligations:cases.length,
  unfunded:cases.filter(x=>!x.ok).length,proof:spawnSync(lean,["--version"],{encoding:"utf8"}).stdout.trim()},null,2));
