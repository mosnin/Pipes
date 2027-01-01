import { protocolSchema, scenarioSchema, type Book, type Command } from "../format";
import { component, constant, input, measure, mount, output, read, wire } from "./helpers";
import { regulatedDrive } from "./drive";

const V="kg*m^2/s^3/a", T="kg*m*m/s^2", P="kg*m^2/s^3";

/** Two instances share a load and speed controller. The switching model
 * uses ideal contactors, a decoupled winding with resistive current decay
 * and a pretracking voltage command in each channel. */
export function standbyDrive():Book {
  const b=regulatedDrive();
  b.sampledForcing=true;
  const get=(id:string)=>b.definitions.find(d=>d.id===id)!;
  const motor=get("motor");
  motor.parts.push(constant("connected","Contactor",1));
  motor.ports.push(input("connected","Contactor"));
  for (const part of motor.parts) if (part.kind==="auxiliary") {
    if (part.id==="emf") part.equation="connected * factor * omega";
    if (part.id==="torque") part.equation="connected * factor * armature.current";
  }
  motor.note="With the contactor open the winding freewheels through its resistance. Torque, back EMF coupling and terminal supply drop to zero.";
  motor.links.push(wire("connected","torque"),wire("connected","emf"));
  const limiter=get("limiter");
  for (const p of limiter.parts) if (p.id==="ceiling" && p.kind==="constant") p.value=42;
  const regulator=get("regulator");
  regulator.note="A feedback term unwinds the integrator when the voltage request saturates. Freeze the controller when neither contactor is energized.";
  regulator.parts.push(constant("tracking","Recovery rate",5,"1/s"));
  for (const part of regulator.parts) if (part.kind==="flow" && part.id==="accumulate") {
    part.equation="if(limit > 0, error + tracking * safediv(max(-limit, min(limit, request)) - request, ki, 0), 0)";
  }
  for (const part of regulator.parts) if (part.kind==="constant") {
    if (part.id==="kp") part.value=.5;
    if (part.id==="ki") part.value=.8;
    if (part.id==="limit") part.value=78;
  }
  for (const part of get("power").parts) if (part.kind==="constant" && part.id==="bus") part.value=78;
  delete get("control").protocol;
  delete get("power").protocol;

  const channel=component("channel","Drive channel",
    "A separate power stage, motor and thermal circuit. The inactive winding carries no torque. Both command filters track the same request until a transfer.",
    [constant("request","Controller output",0,V),constant("omega","Shaft speed",0,"1/s"),
      constant("connected","Contactor",1),mount("power","Converter"),mount("motor","Traction motor"),mount("cooling","Cooler"),
      read("bus","Preselected command","power.voltage",V),read("applied","Switched supply","connected * bus",V)],
    [wire("request","power.request"),wire("omega","motor.omega"),wire("connected","motor.connected"),
      wire("power.voltage","bus","Filter","+","control",{order:1,time:.1}),
      wire("connected","applied"),wire("bus","applied"),wire("applied","motor.supply"),
      wire("motor.loss","cooling.loss"),wire("cooling.temp","power.sensor","Thermal feedback","+","evaluation")],
    [input("request","Command"),input("omega","Speed"),input("connected","Contactor"),
      output("torque","Torque","motor.torque"),output("temp","Temperature","cooling.temp"),
      output("loss","Loss","motor.loss")]);
  channel.protocol=protocolSchema.parse({sync:[{id:"trip",name:"Thermal trip",members:["cooling.overheat"]}]});
  b.definitions.push(channel);
  const root=component("drive","Standby drivetrain",
    "Two 78 V channels share a shaft. A primary trip transfers demand to the reserve. If that channel also trips, power is lost. The speed sensor, controller and shaft remain common points of failure.",
    [mount("profile","Drive cycle"),mount("control","Speed control"),mount("shaft","Drivetrain"),
      mount("primary","Primary drive","channel"),mount("reserve","Standby drive","channel"),
      constant("selector","Drive selection",1),constant("available","Standby availability",1,"1","Set to zero to simulate a transfer request with no standby torque. The selector records the request, even on failure."),
      read("normal","Primary connected","max(0, 1 - abs(selector - 1))"),
      read("backup","Standby connected","if(available > 0, max(0, 1 - abs(selector - 2)), 0)"),
      read("total","Combined torque","primary.torque + reserve.torque",T),
      read("loss","Combined winding loss","primary.loss + reserve.loss",P)],
    [wire("profile.target","control.target","Demand","+","control"),
      wire("shaft.omega","control.omega","Encoder","+","evaluation",{order:1,time:.075}),
      wire("selector","normal"),wire("selector","backup"),wire("available","backup"),wire("normal","primary.connected"),wire("backup","reserve.connected"),
      wire("control.request","primary.request"),wire("control.request","reserve.request"),
      wire("shaft.omega","primary.omega"),wire("shaft.omega","reserve.omega"),
      wire("primary.torque","total"),wire("reserve.torque","total"),wire("total","shaft.torque","Torque"),
      wire("primary.loss","loss"),wire("reserve.loss","loss")],
    [output("rpm","Shaft speed","shaft.rpm"),output("heat","Loss","loss")],
    [measure("Final speed","shaft.rpm","end",{min:1690,max:1750}),
      measure("Primary temperature","primary.cooling.pack.coil.temperature","maximum",{max:360}),
      measure("Tracking error","control.error_abs","mean",{from:14,until:19,max:2}),
      measure("Primary current","primary.motor.armature.current","maximum",{max:56}),
      measure("Standby temperature","reserve.cooling.pack.coil.temperature","maximum",{max:360}),
      measure("Standby current","reserve.motor.armature.current","maximum",{max:56}),
      measure("Combined copper loss","loss","integral"),measure("Reserve use","backup","integral")]);
  b.definitions[0]=root;
  const primary="primary.cooling.pack", reserve="reserve.cooling.pack";
  root.protocol=protocolSchema.parse({
    states:[{id:"off",name:"Off"},{id:"ready",name:"Charged"},{id:"drive",name:"Primary"},
      {id:"hold",name:"Standby"},{id:"armed",name:"Standby and charged"}],initial:"off",
    transitions:[
      {from:"off",to:"ready",on:"charge",name:"Precharge"},
      {from:"hold",to:"armed",on:"charge",name:"Precharge"},
      {from:"ready",to:"drive",on:"start",name:"Start primary"},
      {from:"armed",to:"drive",on:"start",name:"Start primary"},
      {from:"drive",to:"hold",on:"transfer",external:true},
      {from:"hold",to:"off",on:"drop",external:true},{from:"armed",to:"off",on:"drop",external:true},
      ...["ready","drive","hold","armed"].map(from=>({from,to:"off",on:"stop",name:"Isolate drive"}))
    ],
    sync:[
      {id:"trip",name:"Transfer to standby",members:["transfer","primary.trip"]},
      {id:"disconnect",name:"Standby thermal trip",members:["drop","reserve.trip"]}
    ],
    blocks:[{event:"start",when:[{path:primary,state:"hot"}]},{event:"start",when:[{path:reserve,state:"hot"}]}],
    rules:[
      {id:"primary_safe",name:"No hot primary",kind:"forbid",when:[{state:"drive"},{path:primary,state:"hot"}]},
      ...["hold","armed"].map(state=>({id:"reserve_"+state,name:"No hot standby while "+state,kind:"forbid",when:[{state},{path:reserve,state:"hot"}]})),
      {id:"isolate",name:"Can disconnect both drives",kind:"recover",when:[{state:"off"}]},
      {id:"service",name:"Can return to primary",kind:"recover",when:[{state:"drive"}]},
      {id:"available",name:"Can transfer to standby",kind:"reach",when:[{state:"hold"}]}
    ]
  });
  const levels=[
    ...["off","ready"].flatMap(state=>[{machine:"",state,parameter:"selector",value:0},
      {machine:"",state,parameter:"control.regulator.limit",value:0}]),
    {machine:"",state:"drive",parameter:"selector",value:1},
    ...["hold","armed"].map(state=>({machine:"",state,parameter:"selector",value:2}))
  ];
  function adapt(event:string) {
    return event==="power.charge" ? "charge" : event==="cooling.pack.recover" ? "primary."+event : event;
  }
  const source=b.scenarios!;
  b.scenarios=["reactive","cutout"].map(id=>{
    const old=source.find(s=>s.id===id)!;
    const commands:Command[]=old.commands.map(c=>({...c,event:adapt(c.event),
      ...("after" in c ? {after:{...c.after,event:adapt(c.after.event)}}:{}),
      ...("when" in c ? {when:{...c.when,path:"primary."+c.when.path}}:{})}));
    commands.push({event:"disconnect",when:{path:reserve+".coil.temperature",op:"gte",threshold:315},expect:"observe"},
      {event:reserve+".recover",when:{path:reserve+".coil.temperature",op:"lte",threshold:313},expect:"observe"});
    return scenarioSchema.parse({id,period:.025,name:id==="reactive"?"Transfer on a measured trip":"Transfer on an injected trip",
      note:"One primary trip and one standby trip are modeled. Both circuits use an ideal switch. Test overloading the standby and verify the common controller separately.",
      commands,couplings:levels});
  });
  const repeating=structuredClone(b.scenarios[0]);
  repeating.id="recurring";
  repeating.name="Repeated trips and recovery";
  repeating.note="Continue observing both channels after every recovery. A second trip can leave both channels isolated. The simulation ends at 30 s. Pending follow-ups after that time are outside the test.";
  for (const c of repeating.commands) {
    if ("when" in c) c.repeat=true;
    else if ("after" in c) c.after.each=true;
  }
  b.scenarios.push(repeating);
  return b;
}
