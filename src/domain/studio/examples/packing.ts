import { book, carry, component, constant, flow, measure, mount, output, outside, read, stock } from "./helpers";

// Two copies of the same line. Both processing stages must be upgraded
// before either line contributes more. The two sites share one carrier.
export function packingNetwork() {
  const rate = "item/hour";
  return book(8,.25,"hour",
    component("packing","Packing network",
      "Two packing lines share a carrier. Compare the five proposed changes and trace shipments back to each installed stage.",
      [mount("east","East site","line"),mount("west","West site","line"),mount("carrier","Carrier"),
        outside("supply","Orders"),flow("ship","Ship orders","min(east.ready + west.ready, carrier.room)",rate,true),
        stock("delivered","Orders shipped",0,"item",true)],
      carry("supply","ship","delivered"),[output("orders","Orders shipped","delivered")],
      [measure("Orders in eight hours","delivered","end",{min:160})]),
    component("line","Packing line",
      "A packing station and an inspection station in series. Both have to finish each order.",
      [mount("pack","Packing","station"),mount("check","Inspection","station"),
        read("ready","Line capacity","min(pack.rate, check.rate)",rate)],[],
      [output("ready","Line capacity")]),
    component("station","Processing station",
      "The same station is used four times. Each occurrence has its own operating limit.",
      [constant("limit","Station rate",8,rate)],[],[output("rate","Station rate","limit")]),
    component("carrier","Shared carrier",
      "The carrier sets a ceiling on shipments from both sites combined.",
      [constant("limit","Carrier rate",16,rate)],[],[output("room","Carrier rate","limit")]));
}

export const packingChanges = {
  target:"delivered", changes:{
    "carrier.limit":22, "east.pack.limit":14, "east.check.limit":14, "west.pack.limit":12, "west.check.limit":12
  }
};
