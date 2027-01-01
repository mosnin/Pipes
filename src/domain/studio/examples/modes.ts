import { protocolSchema, scenarioSchema, type Book } from "../format";

function assign(book: Book, data: Record<string, unknown>) {
  for (const d of book.definitions) if (data[d.id]) d.protocol = protocolSchema.parse(data[d.id]);
  return book;
}

/** Discrete controller assumptions for the example. Temperature events are
 * abstract disturbances. They are independent of a particular solver run. */
export function controller(book: Book) {
  book.scenarios = [scenarioSchema.parse({
    id:"thermal", name:"Restart after a thermal trip",
    note:"Illustrative one-shot trip at 315 K. A zero bus command represents active electrical braking in this model. The controller keeps integrating until it saturates.",
    couplings:[
      {machine:"power",state:"open",parameter:"power.bus",value:0},
      {machine:"power",state:"ready",parameter:"power.bus",value:0}
    ],
    commands:[
      {event:"power.charge",at:0}, {event:"start",at:.5},
      {event:"trip",when:{path:"cooling.pack.coil.temperature",op:"gte",threshold:315},expect:"fire"},
      {event:"power.charge",at:2}, {event:"start",at:2.25,expect:"block"},
      {event:"cooling.pack.recover",when:{path:"cooling.pack.coil.temperature",op:"lte",threshold:313},expect:"fire"},
      {event:"start",at:8.25}
    ]
  })];
  const fault=structuredClone(book.scenarios[0]);
  fault.id="cutout";
  fault.name="Forced trip and recovery";
  fault.note="Inject a thermal fault at 1.175 s and release it at 7.75 s regardless of temperature. While stopped, inhibit further integral windup. Compare with the temperature-driven scenario.";
  fault.commands[2]={event:"trip",at:1.175,expect:"fire"};
  fault.commands[5]={event:"cooling.pack.recover",at:7.75,expect:"fire"};
  fault.couplings.push({machine:"control",state:"idle",parameter:"control.regulator.limit",value:0});
  const follow=structuredClone(book.scenarios[0]);
  follow.id="reactive";
  follow.name="Respond to the observed trip";
  follow.note="Start the recovery sequence only when the winding reaches 315 K. Attempt a restart before reset, then wait for a measured recovery. This tests a single trip.";
  follow.commands[3]={event:"power.charge",after:{event:"trip",delay:.825},expect:"fire"};
  follow.commands[4]={event:"start",after:{event:"trip",delay:1.075},expect:"block"};
  follow.commands[6]={event:"start",after:{event:"cooling.pack.recover",delay:.6},expect:"fire"};
  follow.couplings=structuredClone(fault.couplings);
  book.scenarios.push(follow,fault);
  return assign(book, {
    control: {
      initial: "idle",
      states: [{ id: "idle", name: "Idle" }, { id: "enabled", name: "Enabled" }],
      transitions: [
        { from: "idle", on: "enable", to: "enabled" },
        { from: "enabled", on: "stop", to: "idle" },
        { from: "enabled", on: "trip", to: "idle", external: true }
      ]
    },
    power: {
      initial: "open",
      states: [{ id: "open", name: "Open" }, { id: "ready", name: "Charged" }, { id: "live", name: "Live" }],
      transitions: [
        { from: "open", on: "charge", name: "Precharge bus", to: "ready" },
        { from: "ready", on: "connect", to: "live" },
        { from: "live", on: "disconnect", to: "open" },
        { from: "live", on: "trip", to: "open", external: true }
      ]
    },
    pack: {
      initial: "cool",
      states: [{ id: "cool", name: "Normal" }, { id: "hot", name: "Overheated" }],
      transitions: [
        { from: "cool", on: "overheat", to: "hot", external: true },
        { from: "hot", on: "recover", name: "Temperature normal", to: "cool", external: true }
      ]
    },
    cooling: {
      sync: [{ id: "overheat", name: "Overheat", members: ["pack.overheat"] }]
    },
    drive: {
      sync: [
        { id: "start", name: "Start motor", members: ["control.enable", "power.connect"] },
        { id: "stop", name: "Stop motor", members: ["control.stop", "power.disconnect"] },
        { id: "trip", name: "Thermal trip", members: ["cooling.overheat", "control.trip", "power.trip"] }
      ],
      rules: [
        { id: "restart", name: "No hot restart", kind: "forbid", when: [{ path: "power", state: "live" }, { path: "cooling.pack", state: "hot" }] },
        { id: "operable", name: "Motor can run", kind: "reach", when: [{ path: "control", state: "enabled" }] },
        { id: "isolate", name: "Can always isolate power", kind: "recover", when: [{ path: "power", state: "open" }] },
        { id: "cooldown", name: "Every trip eventually cools", kind: "eventually",
          after: [{ path: "cooling.pack", state: "hot" }], when: [{ path: "cooling.pack", state: "cool" }] }
      ]
    }
  });
}

export function peerReview(book: Book) {
  return assign(book, {
    review: {
      initial: "new",
      states: [{ id: "new", name: "Queued" }, { id: "active", name: "In review" },
        { id: "accepted", name: "Accepted" }, { id: "done", name: "Recorded", terminal: true }],
      transitions: [
        { from: "new", on: "take", name: "Assign reviewer", to: "active" },
        { from: "active", on: "accept", name: "Accept evidence", to: "accepted", external: true },
        { from: "active", on: "revise", name: "Return for revision", to: "new", external: true },
        { from: "accepted", on: "record", name: "Record review", to: "done" }
      ]
    },
    [book.root]: {
      sync: [{ id: "publish", name: "Record both reviews", members: ["data.record", "methods.record"] }],
      rules: [
        { id: "together", kind: "forbid", name: "No partial publication", when: [{ path: "data", state: "done" }, { path: "methods", state: "done", not: true }] },
        { id: "possible", kind: "recover", name: "A route to publication remains", when: [{ path: "methods", state: "done" }, { path: "data", state: "done" }] },
        { id: "guaranteed", kind: "eventually", name: "Review always finishes", when: [{ path: "data", state: "done" }] }
      ]
    }
  });
}

export function pump(book:Book) {
  book.scenarios = [scenarioSchema.parse({
    id:"reserve", name:"Service tank hysteresis",
    note:"At high water, cap pumping. A separate low threshold restores full capacity. The feedback policy still sets the actual flow below each cap.",
    couplings:[{machine:"dispatch",state:"eco",parameter:"dispatch.limit",value:85}],
    commands:[
      {event:"dispatch.throttle",when:{path:"delivery.level",op:"gte",threshold:23},repeat:true,expect:"fire"},
      {event:"dispatch.boost",when:{path:"delivery.level",op:"lte",threshold:20},repeat:true,expect:"fire"}
    ]
  })];
  return assign(book,{
    dispatch:{
      states:[{id:"full",name:"Full capacity"},{id:"eco",name:"Reduced capacity"}],initial:"full",
      transitions:[
        {from:"full",on:"throttle",to:"eco",name:"Reduce pumping"},
        {from:"eco",on:"boost",to:"full",name:"Restore capacity"}
      ],
      rules:[{id:"capacity",name:"Full capacity remains available",kind:"recover",when:[{state:"full"}]}]
    }
  });
}
