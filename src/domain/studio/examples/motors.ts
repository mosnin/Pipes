import { book, carry, component, constant, flow, measure, mount, outside, output, read, stock, wire } from "./helpers";

const qty = "motor", rate = "motor/day";
const inlet = (id: string, name: string, binds: string) => ({ id, name, binds, kind:"inflow" as const });
const outlet = (id: string, name: string, binds: string) => ({ id, name, binds, kind:"outflow" as const });

/** A fluid approximation to a fleet exchange program. A motor can visit an
 * installed bench repeatedly. Its identity cannot be inferred from totals. */
export function motorExchange() {
  return book(14, .025, "day",
    component("motors", "Motor exchange",
      "Follow a fleet through an outage, two parallel repair cells and a common return line. Each transfer carries the same quantity.",
      [mount("fleet","Operating fleet"), mount("depot","Repair network"), outside("vendor","Supplier"),
        constant("orders","Replenishment",1.5,rate), flow("purchases","New motors","orders",rate,true),
        flow("collect","Collection","fleet.collection",rate,true), flow("returning","Return freight","depot.release",rate,true)],
      [...carry("vendor","purchases","fleet.receive"),
        ...carry("fleet.pickup","collect","depot.inlet",{order:1,time:.6}),
        ...carry("depot.dispatch","returning","fleet.receive",{order:"pipeline",time:.45}),
        wire("fleet.collection","collect"), wire("depot.release","returning")],
      [output("coverage","Availability","fleet.coverage")],
      [measure("Availability","fleet.coverage","minimum",{min:.94}),
        measure("New motors","purchases","integral"), measure("Returned","returning","integral")]),

    component("fleet","Operating fleet",
      "A four-day weather event raises the failure rate. The crew installs only enough spares to restore the fleet.",
      [stock("active","Installed",300,qty,true), stock("spares","Spares",45,qty,true), stock("failed","Awaiting pickup",3,qty,true),
        constant("target","Required fleet",300,qty), constant("normal","Failure rate",.05,"1/day"),
        constant("weather","Additional failures",.12,"1/day"), constant("change","Swap time",.15,"day"),
        constant("wait","Collection interval",.2,"day"),
        flow("faults","Removed","active * (normal + weather * pulse(4, 4))",rate,true),
        flow("install","Installed per day","max(0, min(spares, target - active)) / change",rate,true),
        read("collection","Pickup rate","failed / wait",rate), read("coverage","Availability","active / target")],
      [...carry("active","faults","failed"), ...carry("spares","install","active"),
        wire("active","install","Shortfall","-"), wire("failed","collection"), wire("active","coverage")],
      [inlet("receive","Supply","spares"), outlet("pickup","Pickup","failed"),
        output("collection","Pickup rate"), output("coverage","Availability")],
      [measure("Spares on hand","spares","minimum",{min:1})]),

    component("depot","Repair network",
      "A common intake sends work to two installations of one repair cell. Both return to the same shipping stock.",
      [stock("waiting","Intake",3,qty,true), stock("ready","Dispatch",3,qty,true),
        mount("east","East cell","cell"), mount("west","West cell","cell",{
          "bench.repair_time":.78, "test.reject":.23, "test.loss":.08 }),
        constant("split","East share",.58), constant("sort_time","Sorting time",.2,"day"),
        constant("ship_time","Dispatch time",.2,"day"),
        flow("to_east","East intake","waiting * split / sort_time",rate,true),
        flow("to_west","West intake","waiting * (1 - split) / sort_time",rate,true),
        flow("from_east","East release","east.rate",rate,true),
        flow("from_west","West release","west.rate",rate,true),
        read("release","Shipping rate","ready / ship_time",rate)],
      [...carry("waiting","to_east","east.inlet",{order:3,time:.3}),
        ...carry("waiting","to_west","west.inlet",{order:3,time:.45}),
        ...carry("east.outlet","from_east","ready"), ...carry("west.outlet","from_west","ready"),
        wire("east.rate","from_east"), wire("west.rate","from_west"), wire("ready","release")],
      [inlet("inlet","Incoming","waiting"), outlet("dispatch","Outgoing","ready"), output("release","Shipping rate")],
      [measure("Peak intake","waiting","maximum"), measure("Dispatched","release","integral")]),

    component("cell","Repair cell",
      "A rebuilt motor must pass inspection. Rejected motors travel back to this cell’s own bench. Scrap leaves the system.",
      [mount("bench","Repair bench"), mount("test","Inspection"),
        flow("inspect","Rebuilt","bench.rate",rate,true), flow("retry","Rework","test.rework",rate,true)],
      [...carry("bench.outlet","inspect","test.inlet",{order:1,time:.2}),
        ...carry("test.outlet","retry","bench.inlet",{order:"pipeline",time:.15}),
        wire("bench.rate","inspect"), wire("test.rework","retry")],
      [inlet("inlet","Incoming","bench.inlet"), outlet("outlet","Inspected","test.outlet"),
        output("rate","Certified rate","test.accept")],
      [measure("Rework","retry","integral"),measure("Scrap","test.scrap","integral")]),

    component("bench","Repair bench","The daily capacity limits throughput as the queue grows.",
      [stock("queue","On bench",6,qty,true), constant("repair_time","Repair time",.55,"day"),
        constant("capacity","Repair capacity",15,rate), read("rate","Repair rate","min(capacity, queue / repair_time)",rate)],
      [wire("queue","rate")],
      [inlet("inlet","Receive","queue"),outlet("outlet","Test","queue"),output("rate","Repairs per day")],
      [measure("Peak queue","queue","maximum",{max:35})]),

    component("test","Inspection","A single inspection stream splits into certified, repairable and retired motors.",
      [stock("queue","In test",3,qty,true), constant("duration","Test time",.3,"day"),
        constant("reject","Rework fraction",.12), constant("loss","Scrap fraction",.06),
        read("tested","Tested","queue / duration",rate), read("accept","Certified","tested * (1 - reject - loss)",rate),
        read("rework","Needs repair","tested * reject",rate), flow("scrap","Retired","tested * loss",rate,true),
        outside("yard","Recycler")],
      [...carry("queue","scrap","yard"),wire("queue","tested"), wire("tested","accept"),
        wire("tested","rework"), wire("tested","scrap")],
      [inlet("inlet","Rebuilt","queue"), outlet("outlet","Tested","queue"),
        output("accept","Certified"),output("rework","Needs repair")]));
}
