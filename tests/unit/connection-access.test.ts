// @vitest-environment node
import {expect,it} from "vitest";
import {accessReport,detail,issue,stages,type Block} from "@/domain/cloud/providers/access";
import {status,type Observation,type Condition} from "@/domain/cloud/providers/check";
import {providerReader} from "@/lib/admetos/providers";

const env={NODE_ENV:"production",ADMETOS_CLIENT_ID:"pipes",ADMETOS_CLIENT_SECRET:"synthetic",
  ADMETOS_ISSUER:"https://issuer.example.test",ADMETOS_CONNECTIONS_URL:"https://catalog.example.test"};
const req={version:"v",tools:["gmail","github","slack"]};
const org="org_Demo0001";
const auth=()=>Response.json({access_token:"synthetic",expires_in:300});
const ok=()=>Response.json({toolkits:[{kind:"connect",slug:"gmail",usable:true},{kind:"instant",slug:"github",usable:true},
  {kind:"connect",slug:"unrequested",usable:true}]});
const reject=(status:number)=>()=>new Response("private upstream text: synthetic",{status});
const fail=()=>{throw Error("private upstream text: synthetic");};

function setup(steps:(()=>Response)[],link:()=>Promise<string|null>=async()=>org){
  let hits=0;
  const reader=providerReader(env,{now:Date.now,orgOfWorkspace:link,fetch:async()=>steps[hits++]()});
  return {hits:()=>hits,read:()=>reader("workspace",req)};
}

it("distinguishes a missing grant from an absent or instant tool without listing the catalog",async()=>{
  const {read,hits}=setup([auth,ok,auth,ok]);
  for(let i=0;i<2;i++){
    const result=await read();
    expect(result).toMatchObject({result:"checked",usable:["gmail"],reasons:{github:"instant",slack:"absent"}});
    expect(JSON.stringify(result)).not.toContain("unrequested");
    const tools=req.tools.map(name=>({name,status:status(result,name,"v",result.at),reason:result.reasons?.[name]}));
    expect(accessReport({tools})).toMatchObject({required:3,available:1,reason:"instant",state:"missing",first:"github"});
    expect(stages({tools}).map(s=>s.result)).toEqual(["Checked","Checked","Checked","Hold"]);
  }
  expect(hits()).toBe(4);
});

it("issues one credential per decision and stops before a catalog read when the issuer declines",async()=>{
  const {read,hits}=setup([auth,ok,reject(403),auth,ok]);
  expect((await read()).usable).toEqual(["gmail"]);
  const blocked=await read();
  expect(blocked).toMatchObject({result:"unknown",block:"denied",usable:[]});
  expect(hits()).toBe(3);
  expect((await read()).usable).toEqual(["gmail"]);
  expect(hits()).toBe(5);
});

const cases:[Block,(()=>Response)[]][]=[
  ["accounts",[fail]],["accounts",[reject(500)]],["denied",[reject(401)]],["busy",[reject(429)]],
  ["catalog",[auth,fail]],["catalog",[auth,reject(503)]],["busy",[auth,reject(429)]],
  ["refused",[auth,reject(403)]],["refused",[auth,reject(401),auth,reject(401)]],
  ["invalid",[auth,()=>Response.json({toolkits:"private"})]],["accounts",[()=>Response.json({private:"synthetic"})]]
];
it.each(cases)("returns a safe %s message and holds every required tool",async(code,steps)=>{
  const {read,hits}=setup(steps);
  const result=await read();
  expect(hits()).toBe(steps.length);
  const tools=req.tools.map(name=>({name,status:status(result,name,"v",result.at)}));
  const block=issue(result,tools);
  expect(block).toBe(code);
  const report=accessReport({tools,block});
  expect(report).toMatchObject({available:0,required:3,state:"unverified",reason:code,
    external_action_authorized:false,action:detail(code)});
  expect(JSON.stringify(report)).not.toMatch(/private|synthetic|org_|example.test/);
});
it.each<Block>(["expired","unknown","busy","setup"])("does not assign %s to a specific service",block=>{
  expect(stages({block,tools:[{name:"gmail",status:"unknown"}]}).map(s=>s.result)).toEqual(Array(4).fill("Unverified"));
});
it("does not attribute an account swap, a stale check or an unrecognized error to a missing toolkit",async()=>{
  let linked=true;
  const {read}=setup([auth,()=>{linked=false;return ok();}],async()=>linked?org:"org_Demo0002");
  const result=await read();
  expect(result).toMatchObject({block:"changed",result:"unknown",usable:[]});
  const tools=[{name:"gmail",status:"unknown" as Condition}];
  expect(issue(result,tools)).toBe("changed");
  expect(issue({...result,block:"private"} as unknown as Observation,tools)).toBe("unknown");
  tools[0].status="stale";
  expect(issue(result,tools)).toBe("expired");
  expect(accessReport({tools:[]})).toMatchObject({state:"unused",available:0,required:0});
});
