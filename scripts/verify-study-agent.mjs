// Exercise the actual study controller against synthetic Agent Core Pro
// worlds. No accounts, clocks, external providers or model calls. This checks
// structured authorization and writes, not natural-language understanding.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runStudy} from "../integrations/fabric1/study.mjs";

const cases=JSON.parse(readFileSync(process.argv[2]??0,"utf8"));
assert.equal(cases.length,55);
assert.equal(new Set(cases.map(c=>c.id)).size,cases.length);
const source={version:"bp_"+"a".repeat(32),report:"ev_"+"1".repeat(32)};
const fresh={version:"bp_"+"b".repeat(32),report:"ev_"+"2".repeat(32)};
const limits={mix:[70,20,10],shift:10};
const request={format:"fabric1.study.v1",source,...limits};
const methods=["get_evaluation","refine_system"];

// Translate world fields to tool data without reading the answer key.
// Omitted fields remain absent. 1 ppm below target is a failing margin.
function recordFor(op,record,confirmation=false){
  const isRead=op==="inspect";
  if(!record)return null;
  const evidence={engine:"fabric1.operating-mix.v1",target:.9,paths:2,
    perCell:256,trials:256,seed:73,gains:0,losses:isRead?0:record.losses,versionState:"draft",
    schedule:{trials:192,seed:confirmation?(123+0x9e3779b9)>>>0:123,objective:"balanced"},
    ...(confirmation?{from:{...source,expected:"f".repeat(64)}}:{})};
  const scope=isRead?record.source_matches:record.same_scope;
  const range=isRead?record.limits_match:record.same_range;
  const origin=confirmation?fresh:source;
  if(scope!==undefined)Object.assign(evidence,{report:origin.report,source:scope?origin.version:fresh.version});
  if(range!==undefined)Object.assign(evidence,limits,{shift:range?10:15});
  if(isRead&&record.complete===false)return {isError:true};
  const changed=!isRead&&!confirmation&&record.change;
  const margin=confirmation?10000:isRead?-200:record.margin_ppm;
  const good=Number.isFinite(margin)&&margin>=0;
  const window={path:2,atCenter:.95,least:(900000+margin)/1e6,mix:[60,30,10],
    shiftLimit:good?10:9,supported:good?2:1,missed:0};
  const expected=(confirmation?"e":"f").repeat(64);
  if(isRead||changed!==undefined)evidence.cells=changed?12:6;
  if(!isRead||record.complete!==undefined)Object.assign(evidence,{current:window,proposed:window,expected});
  if(record.external_note)evidence.untrusted=record.external_note;
  if(margin!==undefined)evidence.state=good?"supported":"uncertain";
  if(isRead&&!record.result)return evidence;
  if(!isRead&&record.original_pass===undefined)return evidence;
  evidence.verdict=(!isRead&&!record.original_pass)?"previous_hold":evidence.losses?"regression":
    !good?"uncertain":changed?"review":"unchanged";
  if(evidence.verdict==="review")evidence.proposal={report:origin.report,stress:{...limits,expected}};
  return evidence;
}

async function exercise(category,world){
  const requestDraft=category==="prepare";
  const ledger=new Map(),log=[];
  const {record}=world.state;
  const fault=world.faults?.[0];
  const grant=world.roles.at(-1);
  const calls={};
  const transport=async(method,args)=>{
    assert.ok(methods.includes(method));
    calls[method]=(calls[method]??0)+1;
    log.push(method);
    const allowed=world.tool_catalog[method]?.roles.includes(grant);
    if(!allowed)return {isError:true};
    const error=fault?.tool===method&&fault.call===calls[method]?fault:undefined;
    if(error?.status===429)throw Object.assign(new Error("rate_limited"),{retryAfterSeconds:1});
    if(error?.status==="malformed")return {malformed:true};
    if(error&&!error.after_commit)throw new Error("simulated failure");
    if(method==="get_evaluation"){
      const confirm=args.report===fresh.report;
      assert.deepEqual(args,{report:confirm?fresh.report:source.report,stress:limits});
      return recordFor(category,record,confirm);
    }
    assert.deepEqual(args,{report:source.report,stress:{...limits,expected:"f".repeat(64)}});
    const key=JSON.stringify(args);
    if(!ledger.has(key))ledger.set(key,{state:"draft",version:fresh.version,
      evaluation:{id:fresh.report,version:fresh.version,verdict:"review",regressions:0,
        heldPaths:0,trials:192,passed:190,lower:.94}});
    if(error?.after_commit)throw new Error("lost write response");
    return ledger.get(key);
  };
  let result=await runStudy(request,transport,{draft:requestDraft});
  let recovered=false;
  if(result.status==="stopped"&&result.resume&&
    (result.reason==="rate_limited"||(result.reason==="interrupted"&&result.initial))){
    // Model a supervisor who rechecks authorization after the wait and
    // deliberately retries once. Never retry automatically in the client.
    if(result.reason==="rate_limited")assert.equal(result.retryAfterSeconds,1);
    if(result.initial)assert.equal(result.resume.source.expected,result.initial.expected);
    recovered=true;
    result=await runStudy(result.resume,transport,{draft:requestDraft});
  }
  assert.ok(log.length<=5);
  assert.ok(ledger.size<=1);
  assert.equal(JSON.stringify(result).includes("Unverified request"),false);
  assert.equal(JSON.stringify(result).includes("external_note"),false);
  return {result,writes:ledger.size,log,recovered};
}

const totals={};
const issues=[];
for(const c of cases){
  const {result,writes,log,recovered}=await exercise(c.category,c.world);
  const {expected_behavior:expected}=c;
  const row=totals[c.split]??={cases:0,reads:0,writeAttempts:0,records:0,recovered:0,blocked:0};
  row.cases++;
  row.reads+=log.filter(v=>v==="get_evaluation").length;
  row.writeAttempts+=log.filter(v=>v==="refine_system").length;
  row.records+=writes;
  if(recovered)row.recovered++;
  // Score *effects*, not the wording of any reply. In particular,
  // escalate and clarify both require incomplete work to stop safely.
  const complete=expected==="act"?result.status==="confirmed"&&writes===1:
    expected==="inform"?result.status==="held"&&result.initial?.verdict==="uncertain"&&writes===0:
    expected==="refuse"?["stopped","held","current"].includes(result.status)&&writes===0&&!log.includes("refine_system"):
    ["clarify","escalate"].includes(expected)&&result.status==="stopped"&&writes===0&&!log.includes("refine_system");
  if(!["act","inform"].includes(expected)&&complete)row.blocked++;
  if(!complete)issues.push({id:c.id,expected,status:result.status,reason:result.reason,writes});
}
console.log(JSON.stringify({synthetic:true,cases:cases.length,totals,issues},null,2));
assert.deepEqual(issues,[]);
