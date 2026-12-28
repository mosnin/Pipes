import { book, carry, component, constant, flow, measure, mount, output, outside, read, stock } from "./helpers";

// A one-hour dispatch envelope. Any subset of sites can pick up load or
// bring additional supply online before the other teams finish.
export function changeover() {
  const rate="kwh/hour";
  return book(1,.125,"hour",
    component("campus","Campus changeover",
      "Three sites share energy storage. Add supply and demand without losing the four kilowatt-hour reserve at either end.",
      [mount("east","East site","branch"),mount("north","North site","branch"),mount("west","West site","branch"),
        constant("opening","Initial charge",12,"kwh"),constant("lower","Low limit",4,"kwh"),constant("upper","High limit",20,"kwh"),
        outside("grid","Sources"),outside("users","Consumers"),
        flow("input","Power in","east.feed + north.feed + west.feed",rate,true),
        flow("use","Power drawn","east.draw + north.draw + west.draw",rate,true),
        stock("store","Stored energy","opening","kwh",true),
        read("margin","Reserve margin","min(store - lower, upper - store)","kwh")],
      [...carry("grid","input","store"),...carry("store","use","users")],
      [output("reserve","Reserve margin","margin")],
      [measure("Stay within the charge limits","margin","minimum",{min:0})]),
    component("branch","Site",
      "Load and supply are separate changes. A crew can finish either one first unless the plan requires an acknowledgment.",
      [constant("demand","Demand",8,rate),constant("supply","Supply",8,rate)],[],
      [output("feed","Available power","supply"),output("draw","Required power","demand")]));
}

export const campusChanges={
  target:"margin",reading:"minimum",hierarchy:"flat",changes:{
    "east.demand":12,"east.supply":12,"north.demand":12,"north.supply":12,"west.demand":12,"west.supply":12
  }
} as const;
// Same assembly, three parallel pairs and an uncertain one- or two-tick
// finish per job. Each review releases the next pair.
export const campusTeam={bound:0,agents:2};
export const campusClock={
  dispatch:[[0,0],[2,3],[4,6]],
  duration:Object.fromEntries(Object.keys(campusChanges.changes).map(path=>[path,[1,2]])),
  review:1,deadline:8,handoff:{target:"store",min:10,max:14}
};
