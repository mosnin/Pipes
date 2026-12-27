import { assemble } from "../assemble";
import { applySettings } from "../composition";
import { constant, input, measure, output, read, wire } from "./helpers";
import { standbyDrive } from "./standby";

/** A design change prompted by peak reverse current under repeated trips.
 * Both instances share the updated converter definition. Each bridge has
 * its own temperature-dependent rail and a distinct winding state. */
export function regenerativeDrive() {
  const b=applySettings(assemble(standbyDrive()), {
    "control.regulator.kp":1,"control.regulator.ki":1.3,
    "primary.motor.armature.l":.03,"reserve.motor.armature.l":.03,
    "reserve.cooling.pack.coil.capacity":240
  });
  const get=(id:string)=>b.definitions.find(d=>d.id===id)!;
  const drive=get("drive"), channel=get("channel"), motor=get("motor"), limiter=get("limiter"), power=get("power");
  const volts="kg*m^2/s^3/a";
  drive.name="Regenerative drivetrain";
  drive.note="Enable reverse current control to compare two ideal bridge designs with the same load, trip logic and numerical limits. The supply is assumed to absorb returned energy. Battery dynamics, rates, switching losses and magnetic saturation are omitted.";
  drive.parts.push(constant("reverse","Reverse current control",0,"1","Set to one to limit both directions of current. Zero retains the original positive-current limiter."));
  for (const id of ["primary","reserve"]) {
    drive.links.push(wire("reverse",id+".reverse","Limit both directions","+","control"));
    drive.measures.push(measure(id==="primary" ? "Primary reverse current" : "Standby reverse current",id+".motor.armature.current","minimum",{min:-56}));
  }
  for (const d of [channel,motor,limiter]) {
    d.parts.push(constant("reverse","Reverse current control",0));
    d.ports.push(input("reverse","Reverse current control"));
  }
  for (const d of [motor,limiter]) {
    d.parts.push(constant("rail","Bridge rail",78,volts));
    d.ports.push(input("rail","Bridge rail"));
  }
  power.ports.push(output("rail","Available voltage","ceiling"));
  channel.links.push(wire("power.rail","motor.rail"),wire("reverse","motor.reverse"));
  motor.links.push(wire("rail","limiter.rail"),wire("reverse","limiter.reverse"));
  limiter.name="Bidirectional voltage limiter";
  limiter.note="The active bridge can return current to the supply. Back EMF and an estimated resistance set a lower and upper terminal voltage. The phase command stays inside the available rail.";
  limiter.parts.push(read("floor_v","Voltage floor","emf - estimate * ceiling",volts));
  limiter.links.push(wire("floor_v","applied"),wire("reverse","applied"),wire("rail","applied"));
  for(const p of limiter.parts) if (p.id==="applied" && p.kind==="auxiliary")
    p.equation="if(reverse > 0, max(-rail,min(rail,max(floor_v,min(input,target)))), max(-abs(input),min(input,target)))";
  return b;
}
