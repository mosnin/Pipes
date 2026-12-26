import { controller } from "./modes";
import { book, carry, component, constant, flow, input, measure, outside, output, read, stock, mount, wire } from "./helpers";

const V = "kg*m^2/s^3/a", T = "kg*m*m/s^2", P = "kg*m^2/s^3", K = "kg*m^2/s^2/a";
const speed = "1/s", energy = "kg*m^2/s^2", thermalC = "kg*m^2/s^2/k", conductance = "kg*m^2/s^3/k";
const rpm = (name: string) => read("rpm", name, "omega * seconds / (2 * pi)", "rev/min");

// All physical equations mount SI base units. Radians are dimensionless.
// RPM is an explicit display conversion with a single scale factor.
export function electricDrive() {
  return controller(book(30, .025, "s",
    component("drive", "Electric drivetrain",
      "A DC motor follows a changing speed command under load. Current produces torque and heat. A warm winding limits the voltage available to the controller.",
      [mount("profile", "Drive cycle"), mount("control", "Speed control"), mount("power", "Power stage"),
        mount("cooling", "Cooling circuit"), mount("shaft", "Drivetrain"), mount("motor", "Traction motor")],
      [
        wire("profile.target", "control.target", "Speed demand", "+", "control"),
        wire("control.request", "power.request", "Command", "+", "control"),
        wire("power.voltage", "motor.supply", "Voltage", "+", "control", { order: 1, time: .1 }),
        wire("motor.torque", "shaft.torque", "Torque"),
        wire("shaft.omega", "control.omega", "Encoder", "+", "evaluation", { order: 1, time: .075 }),
        wire("shaft.omega", "motor.omega", "Shaft speed"),
        wire("motor.loss", "cooling.loss", "Copper loss"),
        wire("cooling.temp", "power.sensor", "Temperature", "+", "evaluation")
      ],
      [output("rpm", "Shaft speed", "shaft.rpm"), output("temp", "Winding temperature", "cooling.temp")],
      [measure("Final speed", "shaft.rpm", "end", { min: 1690, max: 1750 }), measure("Peak temperature", "cooling.pack.coil.temperature", "maximum", { max: 360 }),
        measure("Tracking error", "control.error_abs", "mean", { from: 14, until: 19, max: 2 }),
        measure("Peak current", "motor.armature.current", "maximum", { max: 56 })]),

    component("profile", "Drive cycle", "Two changes to the speed setpoint, in radians per second.",
      [constant("cruise", "Cruise speed", 125, speed), constant("boost", "Speed increase", 115, speed),
        constant("trim", "Final reduction", 60, speed),
        read("target", "Target speed", "cruise + step(boost, 9) - step(trim, 21)", speed)],
      [wire("trim", "target", undefined, "-")], [output("target", "Target speed")]),

    component("control", "Speed control", "A proportional and integral controller uses delayed feedback. Conditional integration limits windup at the nominal bus voltage.",
      [constant("target", "Requested speed", 125, speed), constant("omega", "Encoder", 0, speed),
        read("error", "Speed error", "target - omega", speed), read("error_abs", "Absolute error", "abs(error)", speed),
        mount("regulator", "PI regulator")],
      [wire("omega", "error", undefined, "-"), wire("target", "error"), wire("error", "regulator.error", "Tracking error")],
      [input("omega", "Encoder"), input("target", "Speed demand"), output("request", "Voltage request", "regulator.request")],
      [measure("Mean error", "error_abs", "mean")]),

    component("regulator", "PI regulator", "Integrate the residual only while the command can move toward the setpoint.",
      [constant("error", "Speed error", 0, speed), constant("kp", "Proportional gain", .34, K),
        constant("ki", "Integral gain", .45, V), constant("limit", "Nominal limit", 72, V),
        read("request", "Requested voltage", "kp * error + ki * memory", V),
        stock("memory", "Accumulated error", 0, "1"),
        flow("accumulate", "Error rate", "if(or(abs(request) < limit, request * error < 0), error, 0)", speed), outside()],
      [...carry("outside", "accumulate", "memory")], [input("error", "Error"), output("request", "Voltage request")]),

    component("power", "Power stage", "The bus clips the command. Thermal protection progressively derates voltage above the warm limit.",
      [constant("request", "Voltage request", 0, V), constant("sensor", "Temperature sensor", 298, "k"),
        constant("bus", "DC bus", 72, V), constant("warm", "Derate above", 334, "k"),
        constant("span", "Protection band", 32, "k"),
        read("ceiling", "Voltage limit", "bus * max(0.25, min(1, 1 - (sensor - warm) / span))", V),
        read("voltage", "Applied voltage", "max(-ceiling, min(request, ceiling))", V)],
      [wire("sensor", "ceiling", undefined, "-"), wire("request", "voltage")],
      [input("request", "Command"), input("sensor", "Temperature"), output("voltage", "Voltage")],
      [measure("Lowest limit", "ceiling", "minimum")]),

    component("motor", "Traction motor", "Back EMF opposes the supply. One motor constant relates speed to voltage and current to torque.",
      [constant("supply", "Supply voltage", 0, V), constant("omega", "Angular speed", 0, speed),
        constant("factor", "Motor constant", .24, K), read("emf", "Back EMF", "factor * omega", V),
        mount("armature", "Armature circuit"), read("torque", "Motor torque", "factor * armature.current", T)],
      [wire("omega", "emf"), wire("supply", "armature.voltage", "Supply"), wire("emf", "armature.emf", "Back EMF"), wire("armature.current", "torque")],
      [input("supply", "Voltage"), input("omega", "Shaft speed"), output("torque", "Torque"), output("loss", "Copper loss", "armature.loss")],
      [measure("Peak torque", "torque", "maximum")]),

    component("armature", "Armature circuit", "Kirchhoff voltage balance drives the winding current.",
      [constant("voltage", "Terminal voltage", 0, V), constant("emf", "Back EMF", 0, V),
        constant("r", "Resistance", .64, "kg*m^2/s^3/a^2"), constant("l", "Inductance", .09, "kg*m^2/s^2/a^2"),
        stock("current", "Winding current", 0, "a"),
        flow("slope", "Current rate", "(voltage - emf - r * current) / l", "a/s"),
        read("loss", "Resistive loss", "current^2 * r", P), outside()],
      [...carry("outside", "slope", "current"), wire("emf", "slope", undefined, "-"), wire("current", "slope", undefined, "-"),
        wire("voltage", "slope")],
      [input("voltage", "Supply"), input("emf", "Back EMF"), output("current", "Current"), output("loss", "Copper loss")]),

    component("shaft", "Drivetrain", "Viscous friction and a load step oppose the shaft torque.",
      [constant("torque", "Motor torque", 0, T), constant("inertia", "Reflected inertia", .105, "kg*m^2"),
        constant("drag", "Viscous friction", .008, "kg*m^2/s"), constant("load", "Added load", 2.5, T),
        stock("omega", "Shaft speed", 0, speed),
        flow("accel", "Acceleration", "(torque - drag * omega - step(load, 13)) / inertia", "1/s^2"),
        constant("seconds", "RPM conversion", 60, "rev*s/min"), rpm("Rotor speed"), outside()],
      [...carry("outside", "accel", "omega"), wire("torque", "accel"), wire("omega", "accel", undefined, "-"),
        wire("load", "accel", undefined, "-")],
      [input("torque", "Torque"), output("omega", "Shaft speed"), output("rpm", "Rotor speed")],
      [measure("Peak speed", "rpm", "maximum")]),

    component("cooling", "Cooling circuit", "Heat moves from winding to housing to air. A temperature sensor reports back to the power stage.",
      [constant("loss", "Heat generated", 0, P), mount("pack", "Thermal assembly"), constant("air", "Ambient air", 298, "k"),
        constant("fan", "Cooling conductance", 22, conductance),
        read("rejection", "Heat rejected", "fan * (pack.outer - air)", P)],
      [wire("loss", "pack.loss", "Winding loss"), wire("rejection", "pack.rejection", "Heat rejected"),
        wire("pack.outer", "rejection", "Housing temperature"), wire("air", "rejection", undefined, "-")],
      [input("loss", "Heat generated"), output("temp", "Winding temperature", "pack.inner")],
      [measure("Heat rejected", "rejection", "integral")]),

    component("pack", "Thermal assembly", "The winding and housing use one thermal mass definition. They have independent temperatures and heat capacities.",
      [constant("loss", "Winding loss", 0, P), constant("rejection", "External cooling", 0, P),
        mount("coil", "Winding", "body"), mount("shell", "Housing", "body", { capacity: 480 }),
        constant("contact", "Thermal coupling", 11, conductance),
        read("transfer", "Conducted heat", "contact * (coil.temp - shell.temp)", P)],
      [wire("loss", "coil.incoming"), wire("transfer", "coil.outgoing"), wire("transfer", "shell.incoming"),
        wire("rejection", "shell.outgoing"), wire("coil.temp", "transfer"), wire("shell.temp", "transfer", undefined, "-")],
      [input("loss", "Dissipation"), input("rejection", "Cooling"), output("inner", "Winding", "coil.temp"), output("outer", "Housing", "shell.temp")]),
    component("body", "Thermal mass", "Internal energy above the reference temperature is a stock. Temperature follows from the heat capacity.",
      [constant("incoming", "Heat in", 0, P), constant("outgoing", "Heat out", 0, P), constant("reference", "Reference", 298, "k"),
        constant("capacity", "Heat capacity", 120, thermalC), stock("stored", "Thermal energy", 0, energy),
        flow("heat", "Net heat", "incoming - outgoing", P), outside(),
        read("temperature", "Temperature", "reference + stored / capacity", "k")],
      [...carry("outside", "heat", "stored"), wire("outgoing", "heat", undefined, "-"), wire("incoming", "heat"), wire("stored", "temperature")],
      [input("incoming", "Heat in"), input("outgoing", "Heat out"), output("temp", "Temperature", "temperature")],
      [measure("Peak temperature", "temperature", "maximum")])));
}

/** A separate idealized converter, before the unchanged winding. Its
 * resistance estimate is deliberately independent of the plant so an
 * experiment can falsify the nominal feed-forward limit. */
export function regulatedDrive() {
  const b = electricDrive();
  const get = (id:string) => b.definitions.find((d) => d.id===id)!;
  const root = get("drive"), motor = get("motor");
  root.name = "Current-limited drivetrain";
  root.note = "Review a proposed power converter and restart interlock. Compare the injected fault with a temperature-triggered trip. Resistance and load changes can still cause missed targets.";
  root.protocol!.blocks.push({event:"start",when:[{path:"cooling.pack",state:"hot"}]});
  const reg = get("regulator");
  for (const v of reg.parts) if (v.kind==="constant") {
    if (v.id==="kp") v.value=.42;
    if (v.id==="ki") v.value=.6;
  }
  motor.parts.push(mount("limiter","Voltage limiter"));
  motor.links = motor.links.filter((e) => e.to!=="armature.voltage");
  motor.links.push(wire("supply","limiter.input","Supply"),wire("emf","limiter.emf","Back EMF"),
    wire("limiter.applied","armature.voltage","Modulated supply","+","control"));
  b.definitions.push(component("limiter","Voltage limiter",
    "An ideal converter caps positive voltage using measured back EMF and estimated winding resistance. It cannot supply more than the command magnitude. Switching delays and losses are omitted.",
    [constant("input","Available supply",0,V),constant("emf","Measured EMF",0,V),
      constant("ceiling","Current reference",48,"a"),constant("estimate","Estimated resistance",.64,"kg*m^2/s^3/a^2"),
      read("target","Voltage ceiling","emf + estimate * ceiling",V),
      read("applied","Terminal command","max(-abs(input), min(input, target))",V)],
    [wire("input","applied"),wire("target","applied")],
    [input("input","Available supply"),input("emf","Measured EMF"),output("applied","Terminal command")]));
  b.scenarios!.reverse();
  return b;
}
