// @vitest-environment node
import {expect,it} from "vitest";
import {createSample} from "@/app/preview/sample";
import {workGraph} from "@/domain/cloud/topology";
import {trace,pathAt} from "@/domain/cloud/lineage/trace";

it("seeds an actual delivery trial comparison and one project without duplicating either on revisit",()=>{
  const space=createSample();
  const ids=space.exampleTrace();
  const contents=space.snapshot();
  expect(space.exampleTrace()).toEqual(ids);
  expect(space.snapshot().projects.map(p=>p.id)).toEqual(contents.projects.map(p=>p.id));
  expect(contents.projects.find(p=>"project:"+p.id===ids.project)?.state).toEqual("completed");
  const graph=workGraph(contents);
  const t=trace(graph,ids.focus,"impact");
  const {nodes,index}=t.frame;
  const end=index.get(ids.target)!,launch=index.get(ids.project)!;
  expect(pathAt(t,end).map(c=>nodes[c.id].title)).toEqual([
    "Offer ranking","Dispatch desk","Delivery promise / 12 shipments"]);
  expect(pathAt(t,launch).map(c=>nodes[c.id].title)).toEqual([
    "Offer ranking","Dispatch desk","Delivery promise","Delivery promise"]);
  const mid=pathAt(t,launch)[2].id;
  const loss=trace(graph,ids.focus,"impact",[nodes[mid].key]);
  expect(loss.rows.find(r=>r.id===launch)?.status).toBe("lost");
  expect(loss.rows.find(r=>r.id===end)?.status).toBe("same");
  expect(trace(graph,ids.project,"origins").after.distance[t.frame.root]).toBe(3);
});
