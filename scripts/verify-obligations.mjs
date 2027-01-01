// Compare Fabric1's reachable paths with an independent Systems Pro checkout.
// SYSTEMS_PRO=/path/to/systems-pro node scripts/verify-obligations.mjs
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createJiti} from "jiti";
import {resolve} from "node:path";

const get=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {planOf}=get("@/domain/cloud/plan");
const {composeSystems}=get("@/domain/cloud/hierarchy");
const {assessEnvelope,proObligations}=get("@/domain/cloud/envelope");
const repo=process.env.SYSTEMS_PRO;
assert.ok(repo,"Set SYSTEMS_PRO to a reviewed checkout.");
const pin="2a43ecd143eb8410d6435496d3a6e59139937e8f";
const git=(...args)=>spawnSync("git",["-C",repo,...args],{encoding:"utf8"});
const rev=git("rev-parse","HEAD").stdout.trim();
assert.equal(rev,pin,"Use the Systems Pro revision from the recorded check.");
assert.equal(git("diff","--quiet","HEAD","--","scripts/compose.py").status,0);
const id=i=>"bp_"+i.toString(16).padStart(32,"0");
const one=(name,costMicros,needs=[])=>({id:name,title:name,costMicros,needs});
const create=(k,tasks)=>({id:id(k),state:"published",pins:{},plan:planOf({name:"Team "+k,goal:"Check independent evidence.",tasks})});
const source=create(1,[one("protocol",2000)]);
const review=create(2,[
  {...one("select",900),routes:["direct","escalate"],voteLimit:3},
  {...one("read",1100,["select"]),when:{task:"select",route:"direct"}},
  {...one("audit",3100,["select"]),when:{task:"select",route:"escalate"}},
  {...one("review",0,["audit"]),kind:"approval"},
  {...one("summary",600,["read","review"]),merge:["read","review"]}
]);
const submit=create(3,[{...one("authorize",0),kind:"approval"},{...one("send",1000,["authorize"]),effect:"external"}]);
const names=Array.from({length:5},(_,i)=>"team"+(i+1));
const parts=[{id:"input",version:source.id},...names.map(k=>({id:k,version:review.id})),{id:"decision",version:submit.id}];
const joins=names.flatMap(k=>[{from:"input",to:k,mode:"results"},{from:k,to:"decision",mode:"results"}]);
const cases=[];
const series=[];
const links={joined:joins,independent:joins.filter(l=>l.to!=="decision")};
for(const [layout,edges] of Object.entries(links)) {
  const {plan,hierarchy}=composeSystems({name:"Portfolio",goal:"Check all five risk areas.",wiring:{parts,links:edges}},
    [source,review,submit]);
  for(const limits of [{budgetMicros:35500},{budgetMicros:50000,reviews:3,leases:40,actions:1},
    {budgetMicros:60000,reviews:6,leases:50,actions:1},{budgetMicros:90000,actions:0}]) {
    const r=assessEnvelope(plan,hierarchy,limits);
    assert.equal(r.total,32);
    series.push({layout,limits,paths:r.total,first:r.first,funded:r.funded,
      jointOnly:r.paths.filter(p=>p.reserve.jointOnly).length});
    for(const path of r.paths) for(const basis of ["initial","reserve"]) {
      const expected=path[basis];
      const record=proObligations(plan,id(layout==="joined"?4:5),limits,path.path,basis);
      const {budgetMicros,leases,reviews,actions}=expected.total;
      const resource={usd_micros:budgetMicros,leases,human_reviews:reviews,external_actions:actions};
      const totals=Object.fromEntries(Object.keys(record.limits).map(k=>[k,resource[k]]));
      cases.push({record,totals,ok:expected.ok,jointOnly:expected.jointOnly});
    }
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
assert.equal(cases.length,512);
assert.ok(series.some(s=>s.jointOnly>0));
assert.equal(new Set(cases.map(x=>x.record.case)).size,cases.length);
console.log(JSON.stringify({synthetic:true,systemsPro:rev,comparisons:cases.length,series},null,2));
