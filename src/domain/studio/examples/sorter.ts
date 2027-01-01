import { protocolSchema } from "../format";
import { book, component, constant, mount, output, read, wire } from "./helpers";

/** Two copies of one reader inspect a carrier. Their lamps clear as the
 * belt moves. A controller must use the history, even with both lamps. */
export function sorter() {
  const routes=["nw","ne","sw","se"];
  const scan=component("reader","Optical reader",
    "A reader lights one of two lamps. Moving the carrier clears the reading.",
    [constant("power","Reader power",6,"W")],[],[output("power","Reader power")]);
  scan.protocol=protocolSchema.parse({
    initial:"empty",
    states:[{id:"empty",name:"Clear"},{id:"first",name:"First mark"},{id:"second",name:"Second mark"}],
    transitions:[
      ...["a","b","c","d"].map((on,i)=>({from:"empty",on,to:i<2?"first":"second"})),
      ...["first","second"].map(from=>({from,on:"clear",to:"empty"}))
    ]
  });
  const sensing=component("sensing","Read station",
    "One reader checks north or south. A second copy checks west or east. Read both before the lamps clear.",
    [mount("row","Row reader","reader"),mount("column","Column reader","reader"),
      read("power","Station power","row.power + column.power","W")],
    [wire("row.power","power"),wire("column.power","power")],[output("power","Station power")]);
  sensing.protocol=protocolSchema.parse({
    sync:[
      ...routes.map((id,i)=>({id,name:"Read "+id.toUpperCase(),members:["row."+"abcd"[i],"column."+"acbd"[i]]})),
      {id:"clear",name:"Clear both lamps",members:["row.clear","column.clear"]}
    ]
  });
  const drive=component("diverter","Transfer drive",
    "An internal register retains the carrier destination. There is one matching route after transfer.",
    [constant("power","Drive power",138,"W")],[],[output("power","Drive power")]);
  drive.protocol=protocolSchema.parse({
    initial:"ready",states:[
      {id:"ready",name:"Bay clear"},
      ...routes.flatMap(q=>[{id:"scan_"+q,name:"Scan "+q.toUpperCase()},{id:"at_"+q,name:"Transfer "+q.toUpperCase()}])
    ],
    transitions:routes.flatMap(q=>[
      {from:"ready",on:q,to:"scan_"+q,external:true},
      {from:"scan_"+q,on:"move",to:"at_"+q},
      {from:"at_"+q,on:"send_"+q,name:"Route "+q.toUpperCase(),to:"ready"}
    ])
  });
  const root=component("sorter","Carrier sorter",
    "Route every incoming carrier. Compare an internal register, two reusable readers or a feed of individual arrival events.",
    [mount("station","Read station","sensing"),mount("drive","Transfer drive","diverter"),
     read("power","Installed power","station.power + drive.power","W")],
    [wire("station.power","power"),wire("drive.power","power")],[output("power","Installed power")]);
  root.protocol=protocolSchema.parse({
    sync:[
      ...routes.map(q=>({id:"arrive_"+q,name:"Arrival "+q.toUpperCase(),members:["station."+q,"drive."+q]})),
      {id:"advance",name:"Advance belt",members:["station.clear","drive.move"]},
      ...routes.map(q=>({id:"route_"+q,name:"Route "+q.toUpperCase(),members:["drive.send_"+q]}))
    ],
    rules:[{id:"clear",kind:"recur",name:"Bay clears again",when:[{path:"drive",state:"ready"}]}]
  });
  return book(6,.25,"s",root,sensing,scan,drive);
}

// At startup an outside loader chooses one of three indistinguishable
// pockets. A pulse swaps the service pocket and one of the two others.
// For the dispatcher with no sensor the possible set is always all three.
export function carousel(){
  const feeder=component("feeder","Index drive",
    "A pulse exchanges one pocket with the service port. A single repeated command leaves another pocket untouched.",
    [constant("pockets","Carousel pockets",3,"item")],[],[output("pockets","Capacity")]);
  const pockets=["left","port","right"];
  feeder.protocol=protocolSchema.parse({
    initial:"unloaded",states:[{id:"unloaded",name:"Loading"},{id:"left",name:"Left"},{id:"port",name:"Service port"},{id:"right",name:"Right"}],
    transitions:pockets.flatMap(from=>[
      {from:"unloaded",on:"load_"+from,name:"Load "+from,external:true,to:from},
      {from,on:"swing_left",name:"Swap left",to:from==="right"?from:from==="port"?"left":"port"},
      {from,on:"swing_right",name:"Swap right",to:from==="left"?from:from==="port"?"right":"port"}
    ])
  });
  const frame=component("frame","Service carousel",
    "Bring the marked item back to the service port repeatedly, even if nobody saw where it was loaded.",
    [mount("drive","Index drive","feeder")],[],[output("capacity","Capacity","drive.pockets")]);
  frame.protocol=protocolSchema.parse({
    rules:[{id:"service",kind:"recur",name:"Visit service port",when:[{path:"drive",state:"port"}]}]
  });
  return book(12,.25,"s",frame,feeder);
}
