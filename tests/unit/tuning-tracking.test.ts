import {expect,it} from "vitest";
import crane from "../../connectors/mlflow/examples/tuning-crane.json";
import first from "../../connectors/mlflow/examples/tuning-held.json";
import packing from "../../connectors/mlflow/examples/tuning-packing.json";
import surge from "../../connectors/mlflow/examples/tuning-surge.json";
import drive from "../../connectors/mlflow/examples/tuning-drive.json";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {inspectTuning} from "@/domain/studio/tuning/agent";
import {craneStudy,dispatchStudy,driveStudy,fullLoad,middleLoad,packingStudy} from "@/domain/studio/tuning/examples";

for(const [id,request,packet] of [
  ["crane",craneStudy,first],
  ["crane",{settings:craneStudy.settings,design:[fullLoad],reserved:[middleLoad]},crane],
  ["packing",packingStudy,packing],
  ["regulator",dispatchStudy,surge],
  ["drive",driveStudy,drive],
] as const)it("exports held tuning evidence for "+id+" · "+packet.design+" design cases",async()=>{
  const data=await inspectTuning(assemble(example(id)),{request,show:"tracking"});
  expect(data).toMatchObject({packet,expected:expect.stringMatching(/^ftn_[0-9a-f]{64}$/)});
  expect(JSON.stringify(packet)).not.toMatch(/ftn_|fs_|payload|gain|sway|command|\.limit/);
  expect(packet.external_action_authorized).toBe(false);
  expect(packet.status).toBe("hold");
},60000);
