import { book, carry, component, constant, flow, measure, mount, output, outside, read, stock } from "./helpers";

// Each building moves its high-demand hours to the other half of a day.
// All fixed settings meet the storage limit. Changing both settings near
// noon can fill storage twice in succession instead of filling and draining.
export function shiftTransfer(){
  const rate="kwh/hour";
  return {...book(8,1,"hour",
    component("depot","Shift transfer",
      "Two buildings share storage. Move their loads between shifts and leave enough energy for the evening crew.",
      [mount("east","East building","office"),mount("west","West building","office"),
        constant("opening","Initial charge",40,"kwh"),constant("lower","Low limit",20,"kwh"),constant("upper","High limit",60,"kwh"),
        constant("feed","Supply",16,rate),outside("grid","Grid"),outside("users","Buildings"),
        flow("input","Power in","feed",rate,true),flow("use","Power drawn","east.draw + west.draw",rate,true),
        stock("store","Stored energy","opening","kwh",true),
        read("margin","Reserve margin","min(store - lower, upper - store)","kwh")],
      [...carry("grid","input","store"),...carry("store","use","users")],
      [output("reserve","Reserve margin","margin")],[measure("Stay within the charge limits","margin","minimum",{min:0})]),
    component("office","Office",
      "Demand changes at hour four. Moving a shift swaps the two rates.",
      [constant("moved","Moved to morning",0),constant("base","Base demand",8,rate),constant("peak","Peak change",2,rate),
        read("load","Building demand","base + peak * (2 * step(1, 4) - 1) * (1 - 2 * moved)",rate)],
      [],[output("draw","Power drawn","load")])),sampledForcing:true};
}
export const transferPlan={spec:{
  target:"margin",reading:"minimum",hierarchy:"flat",changes:{"east.moved":1,"west.moved":1}
},rule:{bound:0,agents:1,before:[["east.moved","west.moved"]]}} as const;

export const transferClock={
  dispatch:[[0,0],[4,6]],duration:{"east.moved":[1,3],"west.moved":[1,1]},review:1,deadline:7,
  handoff:{target:"store",min:56,max:56}
};
