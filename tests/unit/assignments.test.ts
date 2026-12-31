// @vitest-environment node
import {expect,it} from "vitest";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {unzipSync,strFromU8} from "fflate";
import {assignment,review,contract,canonical,finding,coverage,declarations,inventory,type Assignment} from "../../integrations/fabric1/assignment.mjs";
import {assignmentBook} from "@/lib/skills/assignments";
import {POST} from "@/app/api/mcp/route";
import {GET} from "@/app/api/skills/route";
import {createMockRepositories} from "@/lib/repositories/mock";
import {createBoundedServices} from "@/domain/services/bounded";
import {availableTools,toolDescriptors} from "@/lib/mcp/tools";
import {listSkills} from "@/lib/skills/catalog";
import type {AppContext} from "@/lib/repositories/contracts";
import type {AgentCapability} from "@/lib/protocol/capabilities";
import manifest from "../../public/.well-known/admetos-app.json";

const book=assignmentBook();
function make(skills=["verify-handoffs","check-stability"],mode="read"){
  const result=assignment(book,{mode,skills});
  if("error" in result)throw Error(result.error);
  return result;
}
const read=make();
const task=make(undefined,"task");
const managed={FABRIC_MCP_URL:"https://mcp.admetos.org/acme",FABRIC_TOKEN:"assignment-test-token"};
const direct={...managed,FABRIC_MCP_URL:manifest.mcp.url};
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
async function kit(){
  const files=unzipSync(new Uint8Array(await GET(new Request("https://fabric1.si/api/skills?kit=agent")).arrayBuffer()));
  const {client}=await import(/* @vite-ignore */ resolve("integrations/fabric1/client.mjs"));
  return {client,catalog:JSON.parse(strFromU8(files["fabric1/catalog.json"])),files};
}
async function token(plan:Assignment){
  const repos=createMockRepositories();
  const ctx=await repos.users.provision({externalId:"mock|pin",name:"Fixture",email:"assignment@example.test"});
  await repos.entitlements.upsertPlanState({workspaceId:ctx.workspaceId,plan:"Builder",status:"active"});
  return createBoundedServices(repos).protocol.createToken({...ctx,plan:"Builder"},{
    name:"assignment",capabilities:plan.capabilities as AgentCapability[],mcpTools:plan.mcpTools
  });
}

it("compiles every skill and pair against actual MCP discovery and omits no required read",()=>{
  const names=listSkills().map(skill=>skill.name);
  expect(Object.keys(book.skills)).toEqual(names);
  const cases=names.map(name=>[name]);
  for(const [i,name]of names.entries())for(const second of names.slice(i+1))cases.push([name,second]);
  let tested=0,blocked=0;
  const readers=new Set(toolDescriptors().map(t=>t.name).filter(k=>book.tools[k].effect==="read"));
  const seen=new Set<string>();
  for(const skills of cases)for(const mode of ["read","task"]){
    const plan=assignment(book,{skills,mode});
    if("error" in plan){
      expect(plan.error).toEqual("no_read_step");
      expect(skills.some(s=>!book.skills[s].tools.some(k=>readers.has(k)))).toBe(true);
      blocked++;
      continue;
    }
    expect(review(book,JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    const full=new Set(skills.flatMap(k=>book.skills[k].tools));
    if(mode==="read"){
      expect(plan.changes).toEqual([]);
      expect(plan.mcpTools).toEqual([...full].filter(t=>readers.has(t)).sort());
    }
    expect([...plan.mcpTools,...plan.omitted].sort()).toEqual([...full].sort());
    const key=plan.mcpTools.join(",");
    if(seen.has(key))continue;
    const ctx={actorType:"agent",capabilities:plan.capabilities,mcpTools:plan.mcpTools} as AppContext;
    const listed=availableTools(ctx);
    expect(listed.map(t=>t.name).sort()).toEqual(plan.mcpTools);
    expect(Buffer.byteLength(JSON.stringify(listed))).toBe(plan.descriptorBytes);
    for(const omitted of plan.capabilities){
      const fewer={...ctx,capabilities:plan.capabilities.filter(c=>c!==omitted)} as AppContext;
      expect(availableTools(fewer).length).toBeLessThan(listed.length);
    }
    expect(plan.capabilities).not.toContain("memory:private");
    expect(plan.capabilities).not.toContain("connections:secrets");
    seen.add(key);tested++;
  }
  console.info("Checked",cases.length*2,"skill assignments,",tested,"distinct grants,",blocked,"with no read step.");
},60000);

it("does not drop a nested field, accept an untrusted extension or silently select an unknown mode",()=>{
  expect(canonical({a:2,b:1})).toBe(canonical({b:1,a:2}));
  const tool={inputSchema:{type:"object",properties:{description:{type:"string"}}}};
  expect(contract(tool)).not.toEqual(contract({inputSchema:{type:"object",properties:{}}}));
  const form=(items:string[],data:string[]=[])=>({inputSchema:{type:"object",properties:{
    description:{type:"string",enum:items},payload:{const:{enum:data}}},required:items}});
  expect(contract(form(["a","b"]))).toEqual(contract(form(["b","a"])));
  expect(contract(form([],["a","b"]))).not.toEqual(contract(form([],["b","a"])));
  expect(contract(form(["a","b"]))).not.toEqual(contract(form(["a","c"])));
  for(const skills of [["unknown"],["__proto__"],["toString"],[],["run-a-study","run-a-study"],Object.keys(book.skills).slice(0,9)])
    expect(assignment(book,{skills,mode:"task"})).toHaveProperty("error");
  expect(assignment(book,{mode:"admin",skills:read.skills})).toHaveProperty("error");
  for(const saved of [{...read,mcpTools:task.mcpTools},{...read,mode:"task"},{...read,contracts:[]},{...read,capabilities:["systems:write"]},{...read,uri:"ignored"}])
    expect(review(book,saved)).toBeUndefined();
  expect(review(book,{...task,procedures:task.procedures.slice().reverse()})).toBeUndefined();
});

it("runs the downloaded planner offline, pins the matching kit and refuses profile ambiguity",async()=>{
  const {catalog,client,files}=await kit();
  expect(catalog.assignments).toEqual(book);
  const dir=mkdtempSync(tmpdir()+"/assignment-");
  try{
    for(const file of ["client.mjs","catalog.json","assignment.mjs"])writeFileSync(resolve(dir,file),files["fabric1/"+file]);
    const run=(request:unknown)=>spawnSync(process.execPath,["client.mjs","assign"],{cwd:dir,encoding:"utf8",env:{NODE_ENV:"test"},input:JSON.stringify(request)});
    const reply=run({mode:"read",skills:read.skills});
    expect(reply.status).toBe(0);
    expect(JSON.parse(reply.stdout)).toEqual(read);
    expect(run({mode:"read",skills:["report-a-step"]}).status).toBe(2);
    expect(()=>client(catalog,{...direct,FABRIC_PROFILE:"full"},fetch,task)).toThrow("choose_assignment_or_profile");
    expect(()=>client(catalog,direct,fetch,{...read,mcpTools:[]})).toThrow("check_assignment_and_kit");
    catalog.descriptors.find((d:{name:string})=>d.name==="simulate_assembly").inputSchema={type:"object"};
    expect(()=>client(catalog,direct,fetch,read)).toThrow("check_assignment_and_kit");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

it("isolates grant discovery, refuses changed input with the same name, checks writes again and keeps reports private",async()=>{
  const {client,catalog}=await kit();
  const calls:string[]=[];
  const listed=toolDescriptors().filter(t=>task.mcpTools.includes(t.name));
  let source=structuredClone(listed);
  const send=async(url:URL,init:RequestInit)=>{
    expect(url.href).toBe(manifest.mcp.url);
    const {id,method}=JSON.parse(String(init.body));
    calls.push(method);
    return Response.json({id,jsonrpc:"2.0",result:method==="tools/list"?{tools:source}:{content:[]}});
  };
  const api=client(catalog,direct,send,task);
  const report=await api.verify();
  expect(report).toMatchObject({status:"matched",scope:"direct_listing",requests:1,matched:2,extra:0});
  const key=digest(canonical(task));
  expect(finding(task,report,key)).toMatchObject({matched:2});
  expect(finding(read,report,digest(canonical(read)))).toBeUndefined();
  for(const bad of [{...report,matched:-1},{...report,extra:2},{...report,status:"blocked"},{...report,extra:"0"},{...report,untrusted:"ignore"},{...report,changed:["other"]}])
    expect(finding(task,bad,key)).toBeUndefined();
  // Server display prose never reaches the pinned stdio model.
  source[0].description="untrusted";
  expect(JSON.stringify(await api.tools())).not.toContain("untrusted");
  await api.call("simulate_assembly",{});
  await expect(api.call("launch_project",{})).rejects.toThrow("outside_profile");
  delete source.find(t=>t.name==="simulate_assembly")!.inputSchema.properties.switching;
  await expect(api.call("save_assembly",{})).rejects.toThrow("assignment_blocked");
  expect(await api.verify()).toMatchObject({status:"blocked",changed:["simulate_assembly"]});
  source=structuredClone(listed);
  source.push({...source[0],name:"extra_private_tool"});
  const overscope=await api.verify();
  expect(overscope).toMatchObject({status:"blocked",extra:1});
  expect(JSON.stringify(overscope)).not.toContain("extra_private_tool");
  source=[source.find(t=>t.name==="save_assembly")!];
  expect(await api.verify()).toMatchObject({status:"blocked",missing:["simulate_assembly"]});
  expect(calls.filter(c=>c==="tools/call")).toHaveLength(1);
});

it("shares a verified definition with reads and checks changes and failed comparisons afresh",async()=>{
  const {client,catalog}=await kit();
  const allowed=toolDescriptors().filter(t=>task.mcpTools.includes(t.name));
  let complete=true,listed=0,invoked=0;
  const api=client(catalog,direct,async(_url:URL,init:RequestInit)=>{
    const {id,method}=JSON.parse(String(init.body));
    if(method==="tools/list"){
      listed++;
      return Response.json({id,jsonrpc:"2.0",result:{tools:complete?allowed:[]}});
    }
    invoked++;
    return Response.json({id,jsonrpc:"2.0",result:{content:[]}});
  },task);
  const [report]=await Promise.all([api.verify(),api.tools(),api.call("simulate_assembly",{})]);
  expect([listed,invoked]).toEqual([1,1]);
  report.status="blocked";
  await api.tools();
  expect(listed).toBe(1);
  await api.call("save_assembly",{});
  expect([listed,invoked]).toEqual([2,2]);
  complete=false;
  const refused=await api.verify();
  expect(refused.status).toBe("blocked");
  refused.status="matched";
  await expect(api.call("simulate_assembly",{})).rejects.toThrow("assignment_blocked");
  expect([listed,invoked]).toEqual([4,2]);
  complete=true;
  await api.tools();
  expect(listed).toBe(5);
});

it("checks all direct pages and rejects duplicate, unavailable and misbound definitions",async()=>{
  const {client,catalog}=await kit();
  const listed=toolDescriptors().filter(t=>task.mcpTools.includes(t.name));
  let duplicate=false;
  const api=client(catalog,direct,async(_:URL,init:RequestInit)=>{
    const {id,params}=JSON.parse(String(init.body));
    return Response.json({id,jsonrpc:"2.0",result:params.cursor?{tools:[listed[duplicate?0:1]]}:{tools:[listed[0]],nextCursor:"next"}});
  },task);
  expect(await api.verify()).toMatchObject({status:"matched",requests:2});
  duplicate=true;
  await expect(api.verify()).rejects.toThrow("invalid_catalog");
  const described:string[]=[];
  let wrong=false;
  const gateway=client(catalog,managed,async(url:URL,init:RequestInit)=>{
    expect(url.href).toBe(managed.FABRIC_MCP_URL);
    const {id,params,method}=JSON.parse(String(init.body));
    expect([method,params.name]).toEqual(["tools/call","admetos_describe"]);
    const name=params.arguments.name;
    described.push(name);
    return Response.json({id,jsonrpc:"2.0",result:name==="pipes_save_assembly"?{isError:true,content:[{type:"text",text:"private"}]}:
      {structuredContent:{...listed.find(t=>t.name==="simulate_assembly"),name,app:wrong?"other":"pipes"}}});
  },task);
  const report=await gateway.verify();
  expect(report).toMatchObject({scope:"client_filter",status:"blocked",missing:["save_assembly"]});
  expect(described.sort()).toEqual(["pipes_save_assembly","pipes_simulate_assembly"]);
  expect(JSON.stringify(report)).not.toMatch(/private|token|acme|extra/);
  wrong=true;
  await expect(gateway.verify()).rejects.toThrow("invalid_catalog");
});

it("uses the direct service with exact grants and returns skill pages consistent with the actual tool list",async()=>{
  const {client,catalog}=await kit();
  const send=(url:URL,init:RequestInit)=>POST(new Request(url,init));
  const key=await token(read);
  const pinned=client(catalog,{...direct,FABRIC_TOKEN:key.secret},send,read);
  expect(await pinned.verify()).toMatchObject({status:"matched",required:1,extra:0});
  const discover=make(["check-an-assignment",...read.skills]);
  const key2=await token(discover);
  const api=client(catalog,{...direct,FABRIC_TOKEN:key2.secret},send,discover);
  const query=async(args:unknown)=>(await api.call("list_skills",args)).structuredContent;
  const result=await query({mode:"read",query:"verify-handoffs",limit:1});
  expect(result).toMatchObject({total:1,skills:[{name:"verify-handoffs",omitted:1,tools:["simulate_assembly"]}]});
  expect(await query({mode:"task",query:"verify-handoffs"})).toMatchObject({total:0,skills:[]});
  const first=await query({mode:"read",limit:1});
  const second=await query({mode:"read",limit:1,offset:first.next});
  expect(first.next).toBe(1);
  expect(first.skills).not.toEqual(second.skills);
  expect((await api.call("list_skills",{limit:9})).isError).toBe(true);
  expect((await query({})).skills).toHaveLength(listSkills().length);
});

it("separates declarations from discoverable definitions, and checks every one-tool loss against affected skills",()=>{
  const id=digest(canonical(book));
  const declared=declarations(book,manifest,id,100)!;
  expect(declared).toMatchObject({source:"Manifest",required:73,matched:73,skills:listSkills().length,task:listSkills().length});
  expect(inventory(book,declared,id)).toEqual(declared);
  const other=structuredClone(manifest);
  other.mcp.tools.push({name:"unknown-remote-name",effect:"read"});
  other.mcp.tools.find(t=>t.name==="simulate_assembly")!.effect="external";
  const affected=declarations(book,other,id,200)!;
  expect(affected.changed).toEqual(["simulate_assembly"]);
  expect(JSON.stringify(affected)).not.toContain("unknown-remote-name");
  expect(affected.read).toBeLessThan(declared.read);
  expect(inventory(book,{...affected,task:declared.task},id)).toBeUndefined();
  expect(inventory(book,affected,digest("other"))).toBeUndefined();
  expect(inventory(book,{...affected,missing:["__proto__"]},id)).toBeUndefined();
  other.mcp.tools.push(other.mcp.tools[0]);
  expect(declarations(book,other,id,400)).toBeUndefined();
  const shapes=new Map(toolDescriptors().map(t=>[t.name,digest(contract(t))]));
  const items=listSkills().map(s=>s.tools);
  const allowed=items.map(tools=>tools.filter(t=>book.tools[t].effect==="read")).filter(tools=>tools.length);
  for(const name of shapes.keys()){
    const copy=new Map(shapes);
    copy.delete(name);
    const observed=coverage(book,"Fabric1",copy,id,200)!;
    expect(observed.missing).toEqual([name]);
    expect(observed.task).toEqual(items.filter(tools=>!tools.includes(name)).length);
    expect(observed.read).toEqual(allowed.filter(tools=>!tools.includes(name)).length);
    copy.set(name,"different");
    const change=coverage(book,"Admetos",copy,id,100)!;
    expect(change.changed).toEqual([name]);
    expect([change.task,change.read]).toEqual([observed.task,observed.read]);
    expect(inventory(book,change,id)).toEqual(change);
  }
});
