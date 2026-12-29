// @vitest-environment node
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join,relative} from "node:path";
import {afterEach,beforeEach,describe,it,expect} from "vitest";
import {checkPackage} from "../../scripts/server-package";

const routes=["api/mcp/route","api/skills/route","api/runs/[runId]/route","preview/page","(app)/agents/page",
  "(app)/loops/[loopId]/page","(app)/settings/agents/page","(app)/settings/tokens/page"];
const client=["integrations/fabric1/README.md","integrations/fabric1/client.mjs","integrations/fabric1/assignment.mjs","integrations/fabric1/signals.mjs","integrations/fabric1/repairs.mjs","integrations/fabric1/outages.mjs","integrations/fabric1/work-mix.mjs", "integrations/fabric1/repair-metrics.mjs","integrations/fabric1/clocks.mjs","integrations/fabric1/observations.mjs","integrations/fabric1/watch.mjs","integrations/fabric1/fleet.mjs","integrations/fabric1/study.mjs","integrations/fabric1/batch.mjs","integrations/fabric1/metrics.mjs"];
const runtime=[".next/server/chunks/app.js","node_modules/library/index.js"];
const skills=["src/skills/alpha/SKILL.md","src/skills/beta/SKILL.md"];

describe("Production function packaging",()=>{
  let root:string;
  function put(name:string,text="a"){
    mkdirSync(dirname(join(root,name)),{recursive:true});
    writeFileSync(join(root,name),text);
  }
  function trace(route:string,refs:string[]){
    const path=".next/server/app/"+route+".js.nft.json";
    put(path,JSON.stringify({files:refs.map(x=>relative(dirname(join(root,path)),join(root,x)))}));
  }
  beforeEach(()=>{
    root=mkdtempSync(join(tmpdir(),"fabric1-package-"));
    for(const file of [...skills,...runtime,...client])put(file);
    for(const r of routes)trace(r,[...runtime,...skills,...(r==="api/skills/route"?client:[])]);
    trace("health/route",runtime);
  });
  afterEach(()=>rmSync(root,{recursive:true,force:true}));

  it("counts shared dependencies exactly once",()=>{
    const files=new Set([...skills,...runtime,...client]).size;
    expect(checkPackage(root)).toMatchObject({ok:true,routes:9,skills:2,skillRoutes:8,files,bytes:files,unrelated:0});
  });

  it("rejects local state and development assets without exposing their names or contents",()=>{
    put("tests/fixture.json","fixture-only");
    put(".pipes-db.json","workspace-only");
    trace("health/route",[...runtime,"tests/fixture.json",".pipes-db.json"]);
    const report=checkPackage(root);
    expect(report).toMatchObject({ok:false,unrelated:2});
    expect(JSON.stringify(report)).not.toMatch(/pipes-db|fixture|workspace-only/);
  });

  it("reports partial skills and a missing client asset on the affected routes",()=>{
    trace("api/skills/route",[...runtime,...skills,...client.slice(1)]);
    trace("api/mcp/route",[...runtime,skills[0]]);
    trace("health/route",[...runtime,skills[0]]);
    const report=checkPackage(root);
    expect(report.ok).toBe(false);
    expect(report.missing).toEqual(expect.arrayContaining([
      {route:"api/mcp/route",absent:1},{route:"api/skills/route",absent:1},{route:"health/route",absent:1}]));
  });

  it("requires complete manifests and actual files",()=>{
    rmSync(join(root,skills[0]));
    rmSync(join(root,".next/server/app/api/mcp/route.js.nft.json"));
    expect(checkPackage(root)).toMatchObject({ok:false,missingFiles:1,missingRoutes:["api/mcp/route"]});
  });
});
