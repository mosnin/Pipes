// @vitest-environment node
import {expect,it} from "vitest";
import {decision,decisionOf,measured,addDecision,type Decision,type Guards} from "@/domain/cloud/providers/guard-metrics";
import type {Change} from "@/domain/cloud/runtime";
import {activeHolds,checkpoint,defaults,initialize,metricEvent,MIN_CALLS,period,reduceMetrics,signal,WIDTH,
  type MetricPolicy,type Metrics,type Sample} from "@/domain/cloud/metrics";
import {policyRequest} from "@/lib/cloud/monitoring";

const time=period(1783252218123);
const hit=(guard:Decision|undefined,at=time,o:Partial<Sample>={}):Sample=>({
  at:at+30_000,channel:"mcp",elapsed:30,outcome:"ok",replayed:false,guard,...o
});
const approved:Decision={stage:"claim",granted:1,missing:0,unverified:0,stopped:false};
const denied:Decision={stage:"claim",granted:0,missing:1,unverified:0,stopped:true};
const blocked:Decision={...denied,stage:"begin",missing:0,unverified:1};
const policy={...defaults,enabled:true,guardPercent:10,share:true,shareGuards:true};
const board=(p:MetricPolicy=policy):Metrics=>({...initialize(),epoch:"a".repeat(32),since:time,policy:p});
function batch(s:Metrics,samples:Sample[]){
  const at=period(samples[0].at);
  checkpoint(s,samples,at+60_000);
  return checkpoint(s,[],at+WIDTH).events;
}
const repeat=(n:number,value:Decision|undefined,at=time)=>Array.from({length:n},()=>hit(value,at));
const hold=(status:"stale"|"unavailable"|"unknown"):Change=>({
  type:"connection_hold",taskId:"private",connection:{stage:"claim",at:time,status,toolkit:"private"}
});

it("counts each task check while distinguishing independent progress from a stopped command",()=>{
  const diverted=decision([hold("unavailable"),hold("stale"),{type:"claimed",taskId:"open"}])!;
  const progress=decision([hold("unknown"),{type:"claimed",connection:{stage:"claim",at:time,status:"available",toolkit:"private"}}])!;
  const failed=decision([hold("unknown"),hold("unavailable"),hold("stale")])!;
  expect(decision([{type:"claimed",taskId:"private"}])).toBeUndefined();
  expect(diverted).toEqual({stage:"claim",granted:0,missing:1,unverified:1,stopped:false});
  const raw={ok:true};
  const value=measured(raw,progress);
  expect(decisionOf(value)).toEqual({...approved,unverified:1});
  expect(JSON.stringify(value)).toBe('{"ok":true}');
  expect(decisionOf(structuredClone(value))).toBeUndefined();
  const s=board();
  checkpoint(s,[hit(diverted),hit(progress),hit(failed),hit(failed,time,{replayed:true}),hit(failed,time,{outcome:"conflicts"})],time+60_000);
  expect(s.open?.calls).toBe(5);
  expect(s.open?.guards).toEqual({claim:{commands:3,granted:1,stopped:1,diverted:2,missing:2,unverified:4}});
  expect(JSON.stringify(s)).not.toContain("private");
});

it("counts nothing before separate consent and rejects malformed decisions without breaking the next interval",()=>{
  const p={...defaults,enabled:true,share:true};
  const s=board(p);
  expect(batch(s,repeat(20,denied))[0].data).not.toHaveProperty("guardedDispatch");
  expect(s.closed[0].guards).toBeUndefined();
  expect(s.incident).toBeNull();
  const guards:Guards={};
  for(const change of [{granted:2},{missing:0},{unverified:128},{missing:-1},{missing:NaN},{stage:"constructor"},
    {stage:"begin",missing:2},{stopped:"true"},{granted:1}]){
    addDecision(guards,{...denied,...change} as Decision);
  }
  expect(guards).toEqual({});
  const corrupt=hit(denied,time,{outcome:"__proto__" as Sample["outcome"]});
  const before=board();
  checkpoint(before,[corrupt],time+60_000);
  expect(before.open).toBeNull();
  expect(batch(before,repeat(20,approved))[0].data).toMatchObject({guardedDispatch:{claim:{commands:20}}});
});

it("requires a separate sharing option and enough independent commands per stage in a complete interval",()=>{
  const samples=[...repeat(20,approved),...repeat(19,blocked),...repeat(3,undefined)];
  const local=board({...policy,shareGuards:false});
  expect(batch(local,samples)[0].data).not.toHaveProperty("guardedDispatch");
  const mixed=board();
  const [sent]=batch(mixed,samples);
  expect(mixed.closed[0].guards?.begin?.commands).toBe(19);
  expect(mixed.incident).toBeNull();
  expect(sent.data?.guardedDispatch).toEqual({claim:{commands:20,granted:20,missing:0,unverified:0,stopped:0,diverted:0}});
  const row=mixed.closed[0];
  const expanded={...row,guards:{...row.guards,claim:{...row.guards!.claim!,private:"trace"},toolkit:"private"}};
  const checked=metricEvent(mixed.epoch,expanded,true);
  expect(checked.data).toEqual(sent.data);
  expect(JSON.stringify(checked)).not.toMatch(/private|trace|owner|userId|toolkit|actor|credential|token/i);
  expect(metricEvent(mixed.epoch,row).data).not.toHaveProperty("guardedDispatch");
  const partial=board();
  partial.since=time+10;
  expect(batch(partial,repeat(20,blocked))).toEqual([]);
  expect(partial.incident).toBeNull();
  expect(activeHolds(partial.closed,10)).toEqual([]);
});

it("opens at the inclusive threshold and requires fresh evidence on the affected stage before recovery",()=>{
  const s=board();
  batch(s,[...repeat(18,approved),...repeat(2,denied),...repeat(120,undefined)]);
  expect(s.closed[0].condition).toBe("holds");
  const alert=signal(s);
  expect(alert).toMatchObject({topic:"issue",at:time+WIDTH});
  batch(s,[...repeat(19,approved,time+WIDTH),...repeat(35,{...approved,stage:"renew"},time+WIDTH)]);
  expect(signal(s)).toEqual(alert);
  expect(activeHolds(s.closed,10)).toEqual(["claim"]);
  batch(s,[...repeat(20,approved,time+2*WIDTH),...repeat(20,blocked,time+2*WIDTH)]);
  expect(signal(s)).toEqual(alert);
  expect(activeHolds(s.closed,10)).toEqual(["begin"]);
  batch(s,[hit(blocked,time+3*WIDTH),...repeat(19,{...approved,stage:"begin"},time+3*WIDTH)]);
  expect(signal(s)).toMatchObject({topic:"completed",at:time+4*WIDTH});
  expect(activeHolds(s.closed,10)).toEqual([]);
});

it("retains service fault precedence and never treats a small number of calls as twenty commands",()=>{
  const s=board();
  batch(s,[hit({...denied,missing:128}),...repeat(MIN_CALLS,undefined)]);
  expect(signal(s)).toBeNull();
  batch(s,[...repeat(20,denied,time+WIDTH),...Array.from({length:3},()=>hit(undefined,time+WIDTH,{outcome:"errors"}))]);
  expect(s.incident?.condition).toBe("errors");
  batch(s,repeat(20,undefined,time+2*WIDTH));
  expect(s.incident?.condition).toBe("holds");
  batch(s,repeat(20,approved,time+3*WIDTH));
  expect(s.incident?.condition).toBe("clear");
});

it("rejects invalid permission combinations both over HTTP and at the transaction boundary",()=>{
  const grant={level:"Admin" as const,userId:"owner",member:"m",organization:"org"};
  for(const patch of [{share:false},{enabled:false},{guardPercent:0},{guardPercent:101},{guardPercent:undefined},{guardPercent:0.3}]){
    const p={...policy,...patch};
    expect(policyRequest.safeParse({expected:"",policy:p}).success).toBe(false);
    expect(reduceMetrics({workspaceId:"w",update:{op:"configure",epoch:"b".repeat(32),
      userId:"owner",expected:"",policy:p}},initialize(),grant,true,true,time).result).toBe("unavailable");
  }
  expect(policyRequest.safeParse({expected:"",policy}).success).toBe(true);
  expect(policyRequest.safeParse({expected:"",policy:defaults}).success).toBe(true);
});
