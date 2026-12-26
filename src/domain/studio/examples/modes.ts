import { protocolSchema, type Book } from "../format";

function assign(book: Book, data: Record<string, unknown>) {
  for (const d of book.definitions) if (data[d.id]) d.protocol = protocolSchema.parse(data[d.id]);
  return book;
}

/** Discrete controller assumptions for the example. Temperature events are
 * abstract disturbances. They are independent of a particular solver run. */
export function controller(book: Book) {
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
