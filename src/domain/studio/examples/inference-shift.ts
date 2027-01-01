import { book, carry, component, constant, flow, input, measure, mount, outside, output, read, rule, stock, wire } from "./helpers";

// The two examples work on their own. Both return the same two boundary
// quantities (temperature rise in K and heat load in kWh/hour) when joined.
const power = "kwh/hour";

export function inferenceShift() {
  const speed = "case/s";
  return { ...book(7200, 60, "s",
    component("shift", "Inference shift",
      "A two-hour evaluation run with a one-hour burst. The queue uses a nominal rack temperature until a cooling loop returns a reading.",
      [mount("pool", "Inference pool")], [],
      [output("completed", "Completed cases", "pool.completed"), output("heat", "Heat load", "pool.heat")],
      [measure("Cases completed", "pool.completed", "end", { min: 18000 }),
       measure("Peak backlog", "pool.queue", "maximum", { max: 7000 }),
       measure("Heat load", "pool.heat", "maximum", { max: 30 })]),
    component("pool", "Inference pool",
      "Keep arrivals in the backlog when the thermal limit throttles the workers. The rate includes a fixed service headroom.",
      [constant("rise", "Rack temperature rise", 2, "k"), constant("knee", "Throttle above", 4, "k"),
       constant("band", "Throttle range", 8, "k"), constant("ceiling", "Maximum rate", 4.5, speed),
       constant("base", "Normal arrival rate", 2.8, speed), constant("extra", "Additional arrivals", 1.4, speed),
       constant("flush", "Drain time", 300, "s"), constant("idle", "Standing load", 4, power),
       constant("intensity", "Heat per unit of throughput", 5.5, "kwh*s/hour/case"),
       rule("limit", "Temperature policy", "ceiling * max(0.4, 1 - max(0, rise - knee) / band)", speed),
       stock("queue", "Waiting cases", 0, "case", true),
       stock("completed", "Completed cases", 0, "case", true), outside("clients", "Clients"),
       flow("arrivals", "Incoming cases", "base + extra * pulse(1200, 3600)", speed, true),
       flow("process", "Completion rate", "min(limit, arrivals + queue / flush)", speed, true),
       read("heat", "Heat load", "idle + intensity * process", power)],
      [...carry("clients", "arrivals", "queue"), ...carry("queue", "process", "completed"),
        wire("limit", "process", "Admitted work", "+", "control"), wire("rise", "limit", "Thermal feedback", "-")],
      [input("rise", "Temperature rise"), output("heat", "Heat load"), output("completed", "Completed cases")])
  ), sampledForcing: true };
}

export function rackCircuit() {
  return book(2, 0.025, "hour",
    component("rack", "Rack cooling circuit",
      "An isolated rack emits steady heat by default. A bound power signal can drive the rack. Return its temperature rise to a workload controller.",
      [constant("load", "Heat load", 15, power), constant("mass", "Rack thermal mass", 2.5, "kwh/k"),
       mount("sink", "Heat exchanger"), stock("stored", "Stored heat", 5, "kwh", true),
       read("rise", "Temperature rise", "stored / mass", "k"),
       outside("room", "Environment"), flow("absorb", "Absorbed heat", "load", power),
       flow("release", "Rejected heat", "sink.rejected", power)],
      [...carry("room", "absorb", "stored"), ...carry("stored", "release", "room"),
       wire("rise", "sink.rise", "Temperature"), wire("sink.rejected", "release")],
      [input("load", "Heat load"), output("rise", "Temperature rise")],
      [measure("Peak temperature rise", "rise", "maximum", { max: 9 }),
       measure("Rejected energy", "release", "integral")]),
    component("sink", "Heat exchanger", "The radiator has finite conductance and a capacity limit.",
      [constant("rise", "Temperature rise", 2, "k"), constant("gain", "Conductance", 2.6, "kwh/hour/k"),
       constant("cap", "Heat rejection limit", 22, power),
       read("rejected", "Rejected heat", "min(cap, gain * max(0, rise))", power)],
      [], [input("rise", "Temperature rise"), output("rejected", "Rejected heat")]));
}
