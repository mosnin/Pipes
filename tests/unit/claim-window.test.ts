// @vitest-environment node
import {afterEach,expect,it,vi} from "vitest";
import {createClaimWindow} from "@/domain/studio/sweep/claims";
import {sweepService} from "@/domain/studio/sweep/service";
import {studioService} from "@/domain/studio/service";
import {example} from "@/domain/studio/examples";
import {craneSweep} from "@/domain/studio/examples/crane-sweep";
import {createMockRepositories} from "@/lib/repositories/mock";
import {SWEEP_KIND,PART_KIND} from "@/domain/cloud/design-access";
import {type Lease} from "@/domain/studio/sweep/types";
import {convexWorld,localProvider} from "../support/convex-world";

afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllEnvs();});
const k={workspaceId:"tenant_42",id:"search_private",rev:2,part:1};
const owner=(t:ReturnType<ReturnType<typeof createClaimWindow>["enter"]>)=>{
  if(!t.first)throw Error("Expected a unique first caller");
  return t;
};
function signal(){
  let send!:()=>void;
  const wait=new Promise<void>(resolve=>{send=resolve;});
  return {send,wait};
}

it("never transfers a writer, lease or response to a waiting caller",async()=>{
  const gate=createClaimWindow();
  const leader=owner(gate.enter(k));
  const waits=Array.from({length:64},()=>gate.enter(k));
  expect(waits.every(x=>!x.first)).toBe(true);
  expect(()=>gate.enter(k)).toThrow(/busy/);
  leader.begin();
  expect(()=>leader.begin()).toThrow(/busy/);
  const report=gate.report();
  expect(report).toMatchObject({active:1,waiting:64,submitted:1,joined:64,limited:1});
  expect(JSON.stringify(report)).not.toMatch(/tenant_|search_private/);
  leader.close();
  expect((await Promise.all(waits.map(x=>!x.first&&x.settled))).every(x=>x===undefined)).toBe(true);
  expect(gate.report()).toMatchObject({active:0,waiting:0});
});

it("separates epochs, workspaces, searches and groups and bounds concurrent keys",()=>{
  const gate=createClaimWindow({perWorkspace:4,groups:5,waiting:2});
  const leads=[k,{...k,id:"other"},{...k,rev:3},{...k,part:2}].map(v=>owner(gate.enter(v)));
  expect(()=>gate.enter({...k,part:3})).toThrow(/busy/);
  leads.push(owner(gate.enter({...k,workspaceId:"tenant_2"})));
  expect(()=>gate.enter({...k,workspaceId:"tenant_3"})).toThrow(/busy/);
  gate.enter(k);gate.enter({...k,part:2});
  expect(()=>gate.enter({...k,rev:3})).toThrow(/busy/);
  expect(gate.report()).toMatchObject({limited:3,active:5,waiting:2});
  for(const x of leads){x.close();x.close();}
  expect(gate.report()).toMatchObject({active:0,waiting:0});
  expect(()=>createClaimWindow({waitMs:-1})).toThrow(/limit/);
});

it("expires a stalled window without an unobserved late write or cross-generation release",async()=>{
  vi.useFakeTimers();
  const gate=createClaimWindow({waitMs:30});
  const old=owner(gate.enter(k));
  const waiting=gate.enter(k);
  await vi.advanceTimersByTimeAsync(30);
  expect(!waiting.first&&await waiting.settled).toBeUndefined();
  expect(gate.report()).toMatchObject({expired:1,active:0,waiting:0,submitted:0});
  const next=owner(gate.enter(k));
  old.close();
  expect(()=>old.begin()).toThrow(/busy/);
  next.begin();
  expect(gate.report()).toMatchObject({active:1,submitted:1});
  next.close();
  expect(vi.getTimerCount()).toBe(0);
});

it("also checks the monotonic clock when a blocked event loop delays the timer",()=>{
  const time=vi.spyOn(performance,"now").mockReturnValue(50);
  const gate=createClaimWindow({waitMs:20});
  const late=owner(gate.enter(k));
  time.mockReturnValue(70);
  expect(()=>late.begin()).toThrow(/busy/);
  expect(gate.report()).toMatchObject({active:0,expired:1,submitted:0});
});

async function world(local=false){
  const {repos,owner,other}=await (local?localProvider():convexWorld());
  const claims=createClaimWindow({waitMs:30000});
  const s=sweepService(repos,Date.now,claims);
  const release=(await studioService(repos).save(owner,example("crane"))).id;
  const request={...craneSweep,designs:9,partSize:4,finalists:6};
  const plan=await s.plan(owner,release,request);
  const id=plan.quote.id;
  await s.command(owner,release,{op:"start",request,expected:id});
  const before=signal(),reply=signal();
  const command=repos.documents.commit.bind(repos.documents);
  let acquired=0,receipts=0;
  function hold(fault:"none"|"denied"|"lost"="none"){
    vi.spyOn(repos.documents,"commit").mockImplementation(async input=>{
      if(input.put.kind===PART_KIND){
        const d=input.put.data as Lease;
        if(d.part===0&&d.receipt)receipts++;
        if(d.part===0&&!d.receipt&&++acquired===1){
          before.send();
          await reply.wait;
          if(fault==="denied")throw Error("Only the first caller should see this denial.");
          const result=await command(input);
          if(fault==="lost")throw Error("Simulated lost response after a write.");
          return result;
        }
      }
      return command(input);
    });
  }
  const work=()=>sweepService(repos,Date.now,claims).work(owner,{id,part:0});
  const counts=()=>[acquired,receipts];
  return {s,claims,owner,other,id,repos,before:before.wait,reply:reply.send,counts,work,hold,release};
}

for(const local of [false,true])it.skipIf(local&&process.env.FABRIC1_LOAD!=="local")(
  "admits one guarded lease for a synchronized burst across separate services on "+(local?"loopback":"fixture"),async()=>{
    const w=await world(local);
    w.hold();
    const first=w.work();
    await w.before;
    const n=local?7:31;
    const followers=Array.from({length:n},()=>w.work());
    try{
      await vi.waitFor(()=>expect(w.claims.report().joined).toBe(n),{timeout:15000,interval:15});
      await expect(w.s.work(w.other,{id:w.id,part:0})).rejects.toThrow(/unavailable/);
      await expect(w.s.work({...w.owner,role:"Viewer"},{id:w.id,part:0})).rejects.toThrow();
      expect(w.claims.report().waiting).toBe(n);
      expect(w.counts()).toEqual([1,0]);
    }finally{w.reply();}
    const all=await Promise.all([first,...followers]);
    expect(all[0]).toMatchObject({state:"accepted",attempts:1});
    expect(all.slice(1).every(x=>x.state==="busy"||x.replayed&&x.receipt===all[0].receipt)).toBe(true);
    expect(w.counts()).toEqual([1,1]);
    expect(w.claims.report()).toMatchObject({observed:n,joined:n,refresh:0,submitted:1,waiting:0,active:0});
    expect(await w.work()).toMatchObject({state:"accepted",receipt:all[0].receipt,replayed:true});
    expect(w.counts()).toEqual([1,1]);
  },60000);

it("keeps an ambiguous result private and observes a committed lease without taking it over",async()=>{
  const w=await world();
  w.hold("lost");
  const first=expect(w.work()).rejects.toThrow(/lost response/);
  await w.before;
  const other=w.work();
  await vi.waitFor(()=>expect(w.claims.report().waiting).toBe(1));
  w.reply();
  await first;
  expect(await other).toMatchObject({state:"busy",attempts:1});
  expect(await w.work()).toMatchObject({state:"busy",attempts:1});
  expect(w.counts()).toEqual([1,0]);
});

it("does not promote a waiter or share the first caller's exception after denial",async()=>{
  const w=await world();
  w.hold("denied");
  const first=expect(w.work()).rejects.toThrow(/first caller/);
  await w.before;
  const other=expect(w.work()).rejects.toThrow(/changed the search/);
  await vi.waitFor(()=>expect(w.claims.report().waiting).toBe(1));
  w.reply();
  await Promise.all([first,other]);
  expect(w.counts()).toEqual([1,0]);
  expect(w.claims.report()).toMatchObject({refresh:1,active:0,observed:0});
  expect(await w.work()).toMatchObject({state:"accepted",attempts:1});
});

it("lets pause fence the pending claim and isolates the resumed revision",async()=>{
  const w=await world();
  w.hold();
  const first=w.work();
  await w.before;
  const {id}=w;
  await w.s.command(w.owner,w.release,{op:"pause",id,rev:0});
  await w.s.command(w.owner,w.release,{op:"resume",id,rev:1});
  const again=await w.work();
  w.reply();
  // Another epoch may already have a receipt. An existing receipt is
  // always safe to replay without attempting a new write.
  expect(await first).toMatchObject({state:"accepted",replayed:true,receipt:again.receipt});
  expect(again).toMatchObject({state:"accepted",attempts:1});
  expect(w.counts()).toEqual([2,1]);
});

async function screener(w:Awaited<ReturnType<typeof world>>){
  const {repos,owner}=w;
  const capabilities=["systems:read","systems:design"];
  const {id:actorId}=await repos.agentTokens.create({
    name:"Compare variants",workspaceId:owner.workspaceId,createdByUserId:owner.userId,
    tokenHash:"isolated-screen-"+crypto.randomUUID(),tokenPreview:"test",capabilities:[],
    mcp:{tools:["screen_sweep"],capabilities}
  });
  const worker={...owner,actorId,actorType:"agent" as const,mcpTool:"screen_sweep",capabilities};
  const revoke=()=>repos.agentTokens.revoke(actorId);
  return {worker,revoke};
}

it("rechecks a revoked waiting worker before disclosing a lease and again on replay",async()=>{
  const w=await world();
  const {worker,revoke}=await screener(w);
  w.hold();
  const first=w.work();
  await w.before;
  const request={id:w.id,part:0};
  const waiting=expect(w.s.work(worker,request)).rejects.toThrow(/access changed/);
  try{
    await vi.waitFor(()=>expect(w.claims.report().waiting).toBe(1));
    await revoke();
  }finally{w.reply();}
  await waiting;
  expect(await first).toMatchObject({state:"accepted"});
  await expect(w.s.work(worker,request)).rejects.toThrow(/access changed/);
  const second=await screener(w);
  await expect(w.s.work({...second.worker,mcpTool:"run_experiment"},request)).rejects.toThrow(/access changed/);
  expect(await w.s.work(second.worker,request)).toMatchObject({state:"accepted",replayed:true});
  expect(w.counts()).toEqual([1,1]);
  expect(w.claims.report()).toMatchObject({observed:0,refresh:1,joined:1,submitted:1});
});

it("reads lease and current search together when a pause races with a delayed reply",async()=>{
  const w=await world();
  const commit=w.repos.documents.commit.bind(w.repos.documents);
  const claimed=signal(),finish=signal();
  vi.spyOn(w.repos.documents,"commit").mockImplementation(async input=>{
    const result=await commit(input);
    if(input.put.kind===PART_KIND&&!(input.put.data as Lease).receipt){
      claimed.send();
      await finish.wait;
    }
    return result;
  });
  const late=expect(w.work()).rejects.toThrow(/changed the search/);
  await claimed.wait;
  await w.s.command(w.owner,w.release,{op:"pause",rev:0,id:w.id});
  await expect(w.work()).rejects.toThrow(/not taking work/);
  finish.send();
  await late;
  expect(await w.s.status(w.owner,w.id)).toMatchObject({busy:[],done:[],state:"paused"});
});

it("uses shared storage to resolve competing writers on separate servers",async()=>{
  const w=await world();
  w.hold();
  const first=w.work();
  await w.before;
  const gate=createClaimWindow();
  const peer=sweepService(w.repos,Date.now,gate);
  const winner=await peer.work(w.owner,{id:w.id,part:0});
  w.reply();
  expect(winner).toMatchObject({state:"accepted",attempts:1});
  expect(await first).toMatchObject({replayed:true,receipt:winner.receipt});
  expect(w.counts()).toEqual([2,1]);
  for(const window of [w.claims,gate])expect(window.report()).toMatchObject({submitted:1,joined:0,active:0});
});

for(const local of [false,true])it.skipIf(local&&process.env.FABRIC1_LOAD!=="local")(
  "keeps the stored model, held conditions and screening rows out of replay on "+(local?"loopback":"fixture"),async()=>{
    const w=await world(local);
    const read=vi.spyOn(w.repos.documents,"screenStatus");
    const result=await w.work();
    const docs=w.repos.documents;
    const parent=await docs.get(SWEEP_KIND,w.id);
    const request=read.mock.calls[0][0];
    const group=await docs.get(PART_KIND,request.key);
    const compact=await docs.screenStatus(request);
    expect(compact).toMatchObject({state:"running",lease:{receipt:{id:result.receipt}}});
    expect(JSON.stringify(compact)).not.toMatch(/rows|study|payload|gain|validation|design|north|workspaceId|actorId/);
    const bytes=(v:unknown)=>Buffer.byteLength(JSON.stringify(v));
    const prior=bytes(parent)+bytes(group),after=bytes(compact);
    expect(after).toBeLessThan(360);
    expect(after*6).toBeLessThan(prior);
    console.info("screen-status-bytes",{prior,after});
    const get=vi.spyOn(docs,"get");
    const commit=vi.spyOn(docs,"commit");
    expect(await w.work()).toMatchObject({receipt:result.receipt,replayed:true});
    expect(get).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(await docs.screenStatus({...request,part:1})).toBeNull();
    expect(await docs.screenStatus({...request,id:"missing"})).toBeNull();
  },60000);

it("enforces screen grants and workspace checks on the file store as well",async()=>{
  const repos=createMockRepositories();
  const ctx={userId:"usr_1",actorType:"user" as const,actorId:"usr_1",workspaceId:"wks_1",role:"Owner" as const,plan:"Builder" as const};
  const release=(await studioService(repos).save(ctx,example("crane"))).id;
  const request={...craneSweep,designs:9,partSize:4,finalists:6};
  const service=sweepService(repos);
  const {quote:{id}}=await service.plan(ctx,release,request);
  await service.command(ctx,release,{op:"start",request,expected:id});
  const {receipt}=await service.work(ctx,{id,part:0});
  expect(receipt).toBeTruthy();
  expect(await service.work(ctx,{id,part:0})).toMatchObject({receipt,replayed:true});
  await expect(service.work({...ctx,actorId:"other"},{id,part:0})).rejects.toThrow(/access changed/);
  await expect(service.work({...ctx,workspaceId:"other"},{id,part:0})).rejects.toThrow(/access changed/);
});
