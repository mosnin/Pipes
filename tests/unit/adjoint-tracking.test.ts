import {expect,it} from "vitest";
import drive from "../../connectors/mlflow/examples/sensitivity-drive.json";
import header from "../../connectors/mlflow/examples/sensitivity-header.json";
import pool from "../../connectors/mlflow/examples/sensitivity-pool.json";
import {inspectSensitivity} from "@/domain/studio/adjoint/agent";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";

for(const [id,request,packet] of [
  ["drive",{setting:"control.regulator.kp",change:-.08},drive],
  ["tanks",{target:0,setting:"east.initial_volume",change:.25,together:true},header],
  ["compute",{setting:"pool.base",change:.05},pool]
] as const)it("exports held numeric sensitivity evidence for "+id,async()=>{
  const a=assemble(example(id));
  const data=await inspectSensitivity(a,{request,show:"tracking"});
  expect(data).toMatchObject({packet,expected:expect.stringMatching(/^fsg_[0-9a-f]{64}$/)});
  if(!("packet" in data))throw Error("Expected a packet");
  expect(JSON.parse(JSON.stringify(data.packet))).toStrictEqual(packet);
  expect(JSON.stringify(packet)).not.toMatch(/(fs_|motor|header|volume|pool|shaft|reactive|thermal|request|issuer|coherent|coordinator)/);
  expect(JSON.stringify(packet).length).toBeLessThan(4096);
  expect(packet.external_action_authorized).toBe(false);
},60000);
