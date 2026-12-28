// @vitest-environment node
import {afterEach,expect,it,vi} from "vitest";
import {convexWorld,localProvider} from "../support/convex-world";
import {studioService} from "@/domain/studio/service";
import {sweepService} from "@/domain/studio/sweep/service";
import {inspectSweep} from "@/domain/studio/sweep/agent";
import {craneSweep} from "@/domain/studio/examples/crane-sweep";
import {example} from "@/domain/studio/examples";
import {PART_KIND} from "@/domain/cloud/design-access";
import {type Lease,LEASE_MS} from "@/domain/studio/sweep/types";

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});
const request={...craneSweep,designs:9,partSize:4,finalists:6};

async function world(provider="fixture",now=Date.now){
  const {repos,owner,other}=await (provider==="local"?localProvider():convexWorld());
  const s=sweepService(repos,now);
  const source=await studioService(repos).save(owner,example("crane"));
  const release=source.id;
  const start=async(input:object=request)=>{
    const p=await s.plan(owner,release,input);
    return s.command(owner,release,{op:"start",request:input,expected:p.quote.id});
  };
  const c=await start();
  const id=c.quote.id;
  const command=(op:string,rev:number,decision?:string)=>s.command(owner,release,{op,id,rev,...(decision?{decision}:{})});
  return {repos,owner,other,s,start,c,id,release,command};
}

for(const provider of ["fixture","local"])it.skipIf(provider==="local"&&process.env.FABRIC1_LOAD!=="local")(
  provider+" admits one receipt per group, survives replays and freezes exactly one result",async()=>{
    const {repos,owner,other,s,start,c,id,release,command}=await world(provider);
    expect(await start()).toEqual(c);
    expect(c.quote).toMatchObject({parts:2,designs:9,complete:false,screening:40,checks:48,reserved:8,runs:96});
    expect(await s.history(owner,release)).toEqual([c]);
    expect(await s.history(other)).toEqual([]);
    await expect(s.status(other,id)).rejects.toThrow(/unavailable/);
    await expect(s.work(other,{id,part:0})).rejects.toThrow(/unavailable/);
    await expect(s.work({...owner,role:"Viewer"},{id,part:0})).rejects.toThrow();
    await expect(s.work({...owner,systemScope:"project"},{id,part:0})).rejects.toThrow();
    await expect(s.work(owner,{id,part:0,rows:[]})).rejects.toThrow();
    await expect(s.work(owner,{id,part:2})).rejects.toThrow();
    await expect(command("freeze",0)).rejects.toThrow(/every group/);
    const replies=await Promise.all(Array.from({length:6},()=>s.work(owner,{id,part:1})));
    expect(replies.filter(r=>r.state==="accepted"&&!r.replayed)).toHaveLength(1);
    const receipt=await s.work(owner,{id,part:1});
    expect(receipt).toMatchObject({state:"accepted",replayed:true,attempts:1});
    expect(JSON.stringify(receipt)).not.toMatch(/rows|payload|validation|cost|gain/);
    const paused=await command("pause",0);
    expect(await command("pause",0)).toEqual(paused);
    expect(await s.status(owner,id)).toMatchObject({state:"paused",done:[1],ready:[],held:[0]});
    await expect(s.work(owner,{id,part:0})).rejects.toThrow(/taking/);
    await expect(command("resume",0)).rejects.toThrow();
    await command("resume",1);
    await s.work(owner,{id,part:0});
    await expect(s.verified(owner,id)).rejects.toThrow();
    const frozen=await command("freeze",2);
    const decision=frozen.decision!;
    expect(decision.shortlist).toHaveLength(6);
    expect(decision.shortlist).toContain(decision.rank);
    expect(await command("freeze",2)).toEqual(frozen);
    expect((await s.verified(owner,id)).rows).toHaveLength(9);
    const details=await inspectSweep(repos,owner,{view:"rank",id,rank:"0",limit:1});
    expect(details).toMatchObject({rank:"0",passed:false,stable:true,complete:false,readings:[{failed:true}],next:1});
    const page=await inspectSweep(repos,owner,{view:"leaderboard",id,limit:2});
    expect(page).toMatchObject({total:9,next:2,decision:decision.id});
    expect(JSON.stringify(page)).not.toMatch(/validation|gain|payload|trace/);
    await expect(command("confirm",3,"sd_"+"0".repeat(40))).rejects.toThrow();
    expect(await studioService(repos).history(owner,release)).toEqual([]);
    const runs=await Promise.allSettled([command("confirm",3,decision.id),command("confirm",3,decision.id)]);
    expect(runs.some(r=>r.status==="fulfilled")).toBe(true);
    const finish=await command("confirm",3,decision.id);
    expect(finish.state).toBe("finished");
    expect(finish.final?.reserved).toBe(decision.passing?2:0);
    const saved=await studioService(repos).result(owner,finish.final!.study);
    expect(saved.study.candidates[saved.selected].architecture?.rank).toBe(decision.rank);
    expect((await studioService(repos).history(owner,release))).toHaveLength(1);
    expect(await s.work(owner,{id,part:1})).toEqual(receipt);
    expect(await start()).toEqual(finish);
    await expect(command("pause",finish.rev)).rejects.toThrow();
  },60000);

it("rejects stale completion after pause, then reclaims without waiting or duplicating",async()=>{
  const {repos,s,owner,id,command}=await world();
  const original=repos.documents.commit.bind(repos.documents);
  let seen=false;
  vi.spyOn(repos.documents,"commit").mockImplementation(async args=>{
    if(!seen&&args.put.kind===PART_KIND&&(args.put.data as Lease).receipt){
      seen=true;
      await command("pause",0);
      await command("resume",1);
    }
    return original(args);
  });
  await expect(s.work(owner,{id,part:0})).rejects.toThrow(/lease expired/);
  expect(await s.status(owner,id)).toMatchObject({attempts:1,ready:[0,1],busy:[],done:[]});
  expect(await s.work(owner,{id,part:0})).toMatchObject({attempts:2,state:"accepted"});
});

it("holds repeatedly expired leases until a coordinator reviews the search",async()=>{
  let shift=0;
  const {repos,s,owner,id,command}=await world("fixture",()=>Date.now()+shift);
  const original=repos.documents.commit.bind(repos.documents);
  let expired=0;
  vi.spyOn(repos.documents,"commit").mockImplementation(async args=>{
    if(expired<3&&args.put.kind===PART_KIND&&(args.put.data as Lease).receipt){
      expired++;
      shift+=LEASE_MS+1;
      return original({...args,guard:{...args.guard!,notAfter:Date.now()-1}});
    }
    return original(args);
  });
  for(let i=0;i<3;i++)await expect(s.work(owner,{id,part:0})).rejects.toThrow(/lease expired/);
  expect(await s.status(owner,id)).toMatchObject({attempts:3,held:[0],ready:[1]});
  await expect(s.work(owner,{id,part:0})).rejects.toThrow(/expirations/);
  await command("pause",0);
  await command("resume",1);
  expect(await s.work(owner,{id,part:0})).toMatchObject({attempts:4,state:"accepted"});
},30000);

it("rejects a different tool at claim and a revoked grant at publication inside Convex",async()=>{
  const {repos,s,owner,id,release}=await world();
  const capabilities=["systems:design","systems:read"];
  const {id:actorId}=await repos.agentTokens.create({
    name:"Screen",workspaceId:owner.workspaceId,createdByUserId:owner.userId,
    tokenHash:"screen-example",tokenPreview:"test",capabilities:[],mcp:{tools:["screen_sweep"],capabilities}
  });
  const worker={...owner,actorId,actorType:"agent" as const,mcpTool:"screen_sweep",capabilities};
  await expect(s.command(worker,release,{op:"pause",id,rev:0})).rejects.toThrow(/access changed/);
  await expect(s.work({...worker,mcpTool:"run_experiment"},{id,part:0})).rejects.toThrow(/access changed/);
  const commit=repos.documents.commit.bind(repos.documents);
  vi.spyOn(repos.documents,"commit").mockImplementation(async args=>{
    if(args.put.kind===PART_KIND&&(args.put.data as Lease).receipt)
      await repos.agentTokens.revoke(actorId);
    return commit(args);
  });
  await expect(s.work(worker,{id,part:0})).rejects.toThrow(/access changed/);
  expect(await s.status(owner,id)).toMatchObject({ready:[1],busy:[0],done:[],attempts:1});
  await expect(s.work(worker,{id,part:1})).rejects.toThrow(/access changed/);
});

it("recovers a lost confirmation response without a second saved experiment",async()=>{
  let shift=0;
  const {repos,s,owner,id,command,release}=await world("fixture",()=>Date.now()+shift);
  await s.work(owner,{id,part:1});await s.work(owner,{id,part:0});
  const f=await command("freeze",0);
  const commit=repos.documents.commit.bind(repos.documents);
  let fail=true;
  vi.spyOn(repos.documents,"commit").mockImplementation(args=>{
    if(fail&&(args.put.data as {state?:string})?.state==="finished"){
      fail=false;throw new Error("simulated interruption");
    }
    return commit(args);
  });
  await expect(command("confirm",1,f.decision!.id)).rejects.toThrow(/interruption/);
  const checking=await s.status(owner,id);
  expect(checking.state).toBe("checking");
  await expect(command("confirm",2,f.decision!.id)).rejects.toThrow();
  const before=await studioService(repos).history(owner,release);
  expect(before).toHaveLength(1);
  shift=LEASE_MS+1;
  const verified=await command("confirm",2,f.decision!.id);
  expect(verified.final?.study).toBe(before[0].id);
  expect(await studioService(repos).history(owner,release)).toEqual(before);
},30000);
