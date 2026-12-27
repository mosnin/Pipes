import { protocolSchema, scenarioSchema } from "../format";
import { book, carry, component, constant, flow, measure, mount, output, outside, read, stock, wire } from "./helpers";

/** Each instance owns its own fixture and ram. The shared transfer consumes
 * two exported handoffs, each of which moves two local machines. The
 * sampled power profile is separate from the discrete event guarantee. */
export function pressLine() {
  const power="kg*m^2/s^3";
  const fixture=component("fixture","Workholding fixture",
    "Blanks arrive from the feeder. A seated blank can be gauged before clamping. Releasing the clamp returns it to the seat.",
    [constant("hold","Holding demand",60,power),constant("active","Clamp active",0),
      read("draw","Clamping power","hold * active",power)],
    [wire("hold","draw"),wire("active","draw")],[output("draw","Clamping power")]);
  fixture.protocol=protocolSchema.parse({
    initial:"seated",states:[
      {id:"free",name:"Empty"},{id:"seated",name:"Blank seated"},{id:"gauged",name:"Gauged"},{id:"locked",name:"Clamped"}
    ],
    transitions:[
      {from:"free",on:"feed",name:"Blank arrives",to:"seated",external:true},
      {from:"seated",on:"gauge",name:"Gauge blank",to:"gauged"},
      {from:"seated",on:"clamp",name:"Close clamp",to:"locked"},
      {from:"gauged",on:"clamp",name:"Close clamp",to:"locked"},
      {from:"locked",on:"release",name:"Release in place",to:"seated"},
      {from:"locked",on:"eject",name:"Remove part",to:"free"}
    ]
  });
  const ram=component("ram","Press ram",
    "A limit switch indicates the end of the drive stroke. A second stroke can be requested before unloading.",
    [constant("rating","Stroke power",1600,power),constant("drive","Drive active",0),
      read("draw","Motor power","rating * drive",power)],
    [wire("rating","draw"),wire("drive","draw")],[output("draw","Motor power")]);
  ram.protocol=protocolSchema.parse({
    initial:"home",states:[
      {id:"home",name:"At home"},{id:"moving",name:"Descending"},{id:"bottom",name:"Bottom reached"},{id:"done",name:"Raised for unloading"}
    ],
    transitions:[
      {from:"home",on:"stroke",to:"moving"},
      {from:"moving",on:"limit",name:"Limit switch",to:"bottom",external:true},
      {from:"bottom",on:"lift",name:"Raise ram",to:"done"},
      {from:"done",on:"repeat",name:"Repeat stroke",to:"moving"},
      {from:"done",on:"reset",to:"home"}
    ]
  });
  const cell=component("cell","Forming cell",
    "Start a stroke only with the blank clamped. Clamping must last through the lift. Each copy inherits this safety rule.",
    [mount("fixture","Fixture"),mount("ram","Press ram"),read("draw","Cell demand","fixture.draw + ram.draw",power)],
    [wire("fixture.draw","draw"),wire("ram.draw","draw")],[output("draw","Cell demand")]);
  cell.protocol=protocolSchema.parse({
    sync:[
      {id:"stroke",name:"Start stroke",members:["ram.stroke"],when:[{path:"fixture",state:"locked"}]},
      {id:"handoff",name:"Hand off part",members:["fixture.eject","ram.reset"]}
    ],
    rules:[{id:"hold",name:"Hold through lift",kind:"forbid",
      when:[{path:"ram",state:"home",not:true},{path:"fixture",state:"locked",not:true}]}]
  });
  const line=component("line","Paired press line",
    "Two cells share one transfer. Can the operator avoid unsafe releases and guarantee another pair leaves, even if a stroke can be repeated? Open States and choose Progress policy.",
    [mount("left","Left press","cell"),mount("right","Right press","cell",{"ram.rating":1850}),
      flow("demand","Line demand","left.draw + right.draw",power),stock("energy","Electrical work",0,"kg*m^2/s^2"),outside("grid","Supply")],
    [...carry("grid","demand","energy"),wire("left.draw","demand"),wire("right.draw","demand")],
    [output("energy","Electrical work")],
    [measure("Peak power","demand","maximum"),measure("Energy","energy")]);
  line.protocol=protocolSchema.parse({
    sync:[{id:"transfer",name:"Transfer matched pair",members:["left.handoff","right.handoff"]}],
    rules:[
      {id:"pair",name:"Pair transferred",kind:"recur",
        when:[{path:"left.fixture",state:"free"},{path:"right.fixture",state:"free"}]},
      {id:"formed",name:"Both strokes complete",kind:"reach",
        when:[{path:"left.ram",state:"done"},{path:"right.ram",state:"done"}]}
    ]
  });
  const data=book(8,.025,"s",line,cell,fixture,ram);
  // The two strokes can overlap. Size the supply with a conservative
  // concurrent reservation, independently of the observed scenario.
  data.pools=[{id:"panel",name:"Electrical supply",unit:power,limit:4000}];
  for(const d of data.definitions) d.reservations=[{
    pool:"panel",mode:"concurrent",own:d===ram ? "rating" : d===fixture ? "hold" : 0
  }];
  data.scenarios=[scenarioSchema.parse({
    id:"two_pairs",name:"Two transfers under load",period:.1,
    note:"Two scheduled cycles with one optional gauge check. Try to release the right clamp in mid-stroke. A working interlock should block both attempts. Demand includes clamping and the downstroke only.",
    couplings:["left","right"].flatMap(p=>[
      {machine:p+".fixture",state:"locked",parameter:p+".fixture.active",value:1},
      {machine:p+".ram",state:"moving",parameter:p+".ram.drive",value:1}
    ]),
    commands:[0,4].flatMap(t=>[
      ...(t ? [{event:"left.fixture.feed",at:t},{event:"right.fixture.feed",at:t+.1}] : []),
      {event:"left.fixture.gauge",at:t+.2},
      {event:"right.fixture.clamp",at:t+.3},{event:"left.fixture.clamp",at:t+.4},
      {event:"left.stroke",at:t+.6},{event:"right.stroke",at:t+1},
      {event:"right.fixture.release",at:t+1.2,expect:"block"},
      {event:"left.ram.limit",at:t+1.6},{event:"right.ram.limit",at:t+2},
      {event:"left.ram.lift",at:t+2.4},{event:"right.ram.lift",at:t+2.8},
      {event:"transfer",at:t+3}
    ])
  })];
  return data;
}
