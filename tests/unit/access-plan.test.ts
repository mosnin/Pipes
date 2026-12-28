// @vitest-environment node
import {expect,it} from "vitest";
import {accessCatalog,availableTools} from "@/lib/mcp/tools";
import {accessProfiles,planAccess,roles,roleFor,validDesignGrant} from "@/lib/protocol/access";
import {AGENT_CAPABILITIES,hasCapability} from "@/lib/protocol/capabilities";
import type {AppContext} from "@/lib/repositories/contracts";
import {documentAccess} from "@/domain/cloud/design-access";

it("matches every discovery byte, including paired scopes, workflow scope and writes outside the selected profile",()=>{
  const catalog=accessCatalog();
  expect(new Set(catalog.map(t=>t.name))).toHaveLength(72);
  const grants=[
    ...Object.values(roles).map(r=>r.capabilities),...AGENT_CAPABILITIES.map(c=>[c]),
    ["systems:write"],["systems:read","systems:write","connections:secrets"],["runs:read","systems:read"],[],[...AGENT_CAPABILITIES]
  ];
  const profiles=["full",...accessProfiles,"unknown","__proto__"];
  for(const caps of grants)for(const profile of profiles)for(const systemScope of [undefined,"workflow"]){
    const ctx={actorType:"agent",capabilities:caps,systemScope} as AppContext;
    const details=availableTools(ctx,profile);
    const p=planAccess(catalog,caps,profile,systemScope);
    expect(p.listed.map(t=>t.name)).toEqual(details.map(t=>t.name));
    expect(p.bytes).toBe(Buffer.byteLength(JSON.stringify(details)));
    expect(p.allBytes).toBe(Buffer.byteLength(JSON.stringify(availableTools(ctx))));
    expect(p.changes).toBe(p.allowed.filter(t=>t.effect!=="read").length);
  }
  const a=planAccess(catalog,roles.designer.capabilities,"guide");
  expect(a.listed).toHaveLength(3);
  expect(a.changes).toBe(8);
  const worker=planAccess(catalog,roles.designer.capabilities,"screen",undefined,["screen_sweep"]);
  expect(worker.allowed.map(t=>t.name)).toEqual(["screen_sweep"]);
  expect(a.allowed.find(t=>t.name==="draft_system")).toMatchObject({listed:false});
  expect(a.rows.find(t=>t.name==="launch_project")?.missing).toBe("runs:write");
  expect(a.rows.find(t=>t.name==="work_project")?.missing).toBe("runs:write");
  expect(roleFor(["systems:design","systems:read"])).toBe("designer");
  expect(roleFor(["systems:write"])).toBeUndefined();
});

it("limits the new grant to immutable design inserts and requires an explicit read",()=>{
  expect(validDesignGrant(["systems:design"])).toBe(false);
  expect(validDesignGrant(roles.designer.capabilities,"workflow")).toBe(false);
  expect(hasCapability(["systems:design"],"systems:design")).toBe(false);
  for(const cap of AGENT_CAPABILITIES){
    expect(hasCapability(["systems:write"],cap)).toBe(!["connections:secrets","memory:private"].includes(cap));
    expect(hasCapability(roles.designer.capabilities,cap)).toBe(["systems:design","systems:read"].includes(cap));
  }
  for(const kind of ["studio_assembly","studio_experiment","cloud_release","cloud_evaluation"]){
    const put={kind,expectedRev:-1,data:{state:"draft"}};
    expect(documentAccess(put).capability).toBe("systems:design");
    expect(documentAccess({...put,expectedRev:0}).capability).toBe("systems:write");
  }
  expect(documentAccess({kind:"cloud_release",expectedRev:-1,data:{state:"published"}}).capability).toBe("systems:write");
  expect(documentAccess({kind:"cloud_project",expectedRev:-1,data:{}})).toEqual({capability:"runs:write",tools:["launch_project"]});
  expect(documentAccess({kind:"cloud_project",expectedRev:-1,data:{trial:{}}}).tools).toEqual(["launch_trials"]);
  expect(documentAccess({kind:"cloud_project",expectedRev:0,data:{}}).tools).toEqual(["work_project"]);
  expect(documentAccess({kind:"cloud_release",expectedRev:0,data:{state:"draft"}}).tools).toEqual([]);
});
