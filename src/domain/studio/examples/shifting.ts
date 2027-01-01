import { regionalService } from "./regional-service";
import { constant, input, read, wire } from "./helpers";

const rate="case/hour";
export function shiftingService() {
  const model=regionalService();
  const [service,region,desk]=model.definitions;
  const local=["east.queue.local","west.queue.local"];
  service.name="Shifting demand";
  service.note="Two independent signals redistribute a fixed stream of 16 cases per hour. Buy information once per allocation, commit reserve in advance and adjust local rates only from reported categories.";
  service.parts.push(constant("base","Mean demand",8,rate),
    constant("shift","Time zone shift",0,rate),constant("priority","Priority shift",0,rate),
    read("east_demand","East demand","base + shift + priority",rate),
    read("west_demand","West demand","base - shift - priority",rate));
  service.links.push(wire("east_demand","east.demand","East intake"),wire("west_demand","west.demand","West intake"));
  service.operating={inputs:["shift","priority"].map(path=>({path,lo:-2,hi:2}))};
  region.parts.push(constant("demand","Regional demand",8,rate));
  region.ports.push(input("demand","Regional demand"));
  region.links.push(wire("demand","queue.demand","Desk intake"));
  desk.ports.push(input("demand","Incoming cases"));
  desk.operating!.inputs!.find(v=>v.path==="demand")!.lo=4;
  model.recourse={horizon:.5,spans:{},signals:[
    {path:"shift",cuts:[0],error:.05,drift:.1,fee:.4,seenBy:local},
    {path:"priority",cuts:[0],error:.05,drift:.1,fee:.65,seenBy:local}
  ]};
  return model;
}
