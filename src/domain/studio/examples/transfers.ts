import type { TimingContract } from "../format";
import { standbyDrive } from "./standby";

export function transferTiming() {
  const book = standbyDrive();
  const root = book.definitions.find((d)=>d.id === book.root)!;
  const channel = book.definitions.find((d)=>d.id === "channel")!;
  root.name = "Drive transfer timing";
  root.note = "After every transfer to standby, cool the main winding within two seconds. Keep the reserve online until recovery.";
  const reserve = { id:"reserve_on", op:"gte", path:"selector", unit:"1", limit:1.5, scale:1 } as const;
  const entry = { id:"transfer", op:"rise", input:"reserve_on" } as const;
  const restored = { id:"cooled", op:"lte", path:"primary.cooling.pack.coil.temperature", unit:"k", limit:313, scale:1 } as const;
  const response: TimingContract = {
    id:"recovery", name:"Cool after every transfer", timeUnit:"s",
    rows:[reserve, entry, restored,
      { id:"on_time", op:"eventually", from:0, to:2, input:"cooled" },
      { id:"response", op:"implies", left:"transfer", right:"on_time" },
      { id:"all_transfers", op:"always", from:0, to:28, input:"response" }]
  };
  root.contracts = [response, {
    id:"interlock", name:"Keep reserve on until cool", timeUnit:"s",
    rows:[reserve,entry,restored,
      { id:"hold", op:"until", from:0, to:4, left:"reserve_on", right:"cooled" },
      { id:"sequence", op:"implies", left:"transfer", right:"hold" },
      { id:"every_trip", op:"always", from:0, to:26, input:"sequence" }]
  }];
  channel.contracts = [{
    id:"ceiling", name:"Winding temperature ceiling", timeUnit:"s",
    rows:[
      {id:"temperature",op:"lte",path:"cooling.pack.coil.temperature",unit:"k",limit:316,scale:1},
      {id:"throughout",op:"always",input:"temperature",from:0,to:30}
    ]
  }];
  book.scenarios = [...book.scenarios!].sort((a,b)=>Number(b.id==="recurring")-Number(a.id==="recurring"));
  return book;
}
