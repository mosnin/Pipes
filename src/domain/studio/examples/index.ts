import {rotatingDispatch} from "./handoff";
import {fleetRegulator} from "./regulator";
import { burstFleet, evaluationFleet, evaluationLab } from "./lab";
import { pressLine, productionShifts } from "./line";
import { transferTiming } from "./transfers";
import type { Book } from "../format";
import { assemble } from "../assemble";
import { extract } from "../composition";
import { book, component, constant, flow, outside, stock, measure, carry, output } from "./helpers";
import { electricDrive, regulatedDrive } from "./drive";
import { serviceCompany } from "./company";
import { sorter, carousel } from "./sorter";
import { deskBench } from "./desks";
import {heatLoop,adaptiveCooling} from "./heat-loop";
import { shiftingService } from "./shifting";
import { regionalService } from "./regional-service";
import { cooling } from "./cooling";
import { microgrid } from "./grid";
import { motorExchange } from "./motors";
import { twinTanks } from "./tanks";
import { replenishment } from "./supply";
import { regions } from "./regions";
import { crane } from "./crane";
import { pumping } from "./pumping";
import { inferenceService } from "./inference";
import { regenerativeDrive } from "./regen";
import { standbyDrive } from "./standby";
import { waterNetwork } from "./water";
import { shiftTransfer } from "./shift-transfer";
import { changeover } from "./changeover";
import { packingNetwork } from "./packing";
import { researchProgram } from "./research";

import {regionalGrid} from "./regional-grid";
import {twinYards} from "./twin-yards";
import {coolingYard} from "./cooling-yard";
import {drift} from "./drift";
import {rework} from "./rework";
import { inferenceShift, rackCircuit } from "./inference-shift";
import {powertrain,conservation} from "./powertrain";

export const EXAMPLES = [
  { id: "drive", label: "Electric drivetrain", domain: "Mechanical", build: electricDrive },
  { id: "company", label: "Service company", domain: "Business", build: serviceCompany },
  { id: "water", label: "Water distribution", domain: "Engineering", build: waterNetwork },
  { id: "research", label: "Research program", domain: "Research", build: researchProgram },
  { id:"region",label:"Regional power system",domain:"Joint capacity",build:()=>regionalGrid() },
  { id:"twin",label:"Twin cooling yards",domain:"Installed modes",build:twinYards },
  { id:"yard",label:"Cooling yard",domain:"Wiring",build:coolingYard },
  { id:"drift", label:"Rotating frames", domain:"Disturbances", build:drift },
  { id:"rework", label:"Rework network", domain:"Feedback", build:rework },
  { id: "powertrain", label:"Twin powertrain", domain:"Port contracts", build:powertrain },
  { id:"conservation", label:"Bus power limits", domain:"Contract refinement", build:conservation },
  { id: "regulated", label:"Current-limited drivetrain", domain:"Control", build:regulatedDrive },
  { id: "transfers", label:"Drive transfer timing", domain:"Timing", build:transferTiming },
  { id: "standby", label:"Standby drivetrain", domain:"Resilience", build:standbyDrive },
  { id: "support", label: "Customer support", domain: "Operations", build: () => extract(assemble(serviceCompany()), "support") },
  { id: "sales", label: "Sales pipeline", domain: "Sales", build: () => extract(assemble(serviceCompany()), "sales") },
  { id: "regen", label: "Regenerative drivetrain", domain: "Power", build: regenerativeDrive },
  { id: "inference", label: "Replicated inference service", domain: "Reliability", build: inferenceService },
  { id: "pumping", label: "Emergency water network", domain: "Architecture", build: pumping },
  { id: "cooling", label: "Compute rack cooling", domain: "Calibration", build: cooling },
  { id: "supply", label: "Replenishment network", domain: "Logistics", build: replenishment },
  { id: "shifts", label:"Four production turns", domain:"Manufacturing", build:productionShifts },
  { id: "line", label:"Paired press line", domain:"Manufacturing", build:pressLine },
  { id: "lab", label:"Shared evaluation lab", domain:"AI operations", build:evaluationLab },
  { id: "fleet", label:"Evaluation fleet", domain:"Coordination", build:evaluationFleet },
  { id: "bursts", label:"Peak evaluation demand", domain:"Coordination", build:burstFleet },
  { id: "tanks", label: "Twin balancing tanks", domain: "Instrumentation", build: twinTanks },
  { id: "motors", label: "Motor exchange", domain: "Maintenance", build: motorExchange },
  { id: "grid", label: "Island microgrid", domain: "Shared stocks", build: microgrid },
  { id: "crane", label: "Overhead crane", domain: "Co-design", build: crane },
  { id: "regions", label: "Regional inference service", domain: "Capacity", build: regions },
  { id: "thermal", label: "Shared cooling loop", domain: "Operating limits", build: heatLoop },
  { id: "shifting", label: "Shifting demand", domain: "Signal planning", build: shiftingService },
  { id: "regional", label: "Regional service", domain: "Joint controls", build: regionalService },
  { id: "handoff", label:"Dispatch handoff", domain:"Switching", build:rotatingDispatch },
  { id: "regulator", label:"Fleet dispatcher", domain:"Feedback stability", build:fleetRegulator },
  { id: "sorter", label:"Carrier sorter", domain:"Observation and control", build:sorter },
  { id: "carousel", label:"Service carousel", domain:"Controller memory", build:carousel },
  { id: "desks", label:"Request desks", domain:"Service interfaces", build:deskBench },
  { id: "transfer", label: "Shift transfer", domain: "Timed handoffs", build: shiftTransfer },
  { id: "changeover", label: "Campus changeover", domain: "Parallel changes", build: changeover },
  { id: "packing", label: "Packing network", domain: "System contributions", build: packingNetwork },
  { id: "compute", label: "Inference shift", domain: "Demand and temperature", build: inferenceShift },
  { id: "radiator", label: "Rack cooling circuit", domain: "Heat exchange", build: rackCircuit },
  { id: "adaptive", label: "Adaptive cooling", domain: "Measurement and control", build: adaptiveCooling }
];
export function example(id?: string | null): Book {
  return (EXAMPLES.find((x) => x.id === id) ?? EXAMPLES[0]).build();
}
export function blank(name: string, unit = "day") {
  return book(30, .1, unit, component("system", name, "Set the system boundary and the behavior you want to measure.", []));
}
export function balance(name: string, dimension = "item", unit = "day") {
  const rate = dimension + "/" + unit;
  return book(30, .1, unit, component("balance", name, "A stock that changes with incoming and outgoing material.",
    [constant("rate", "Arrival rate", 10, rate), constant("duration", "Residence time", 5, unit),
      outside("source", "Source"), flow("arrivals", "Arrivals", "rate", rate),
      stock("level", "Level", 20, dimension, true), flow("leaving", "Departures", "level / duration", rate), outside("sink", "Sink")],
    [...carry("source", "arrivals", "level"), ...carry("level", "leaving", "sink")],
    [output("amount", "Level", "level")], [measure("End level", "level")]));
}
