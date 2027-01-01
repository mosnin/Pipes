import type { Variant } from "../format";
import { book, carry, component, constant, flow, input, measure, mount, outside, output, read, stock, wire } from "./helpers";

const N="kg*m/s^2", k="kg/s^2", damping="kg/s", velocity="m/s";

// Drive choice affects both the forward force and moving inertia. The
// nominal response is first order and force limited in either direction.
function drive(id:string,name:string,rating:number,mass:number,tau:number){
  return component(id,name,"A reversible drive with a force limit, finite response time and moving mass.",[
    constant("command","Force command",0,N),constant("mass","Total cart mass",mass,"kg"),
    constant("rating","Force limit",rating,N),constant("tau","Response time",tau,"s"),
    read("limited","Limited command","max(-rating, min(rating, command))",N),
    stock("force","Drive force",0,N),outside(),flow("slew","Force change","(limited - force) / tau","kg*m/s^3")
  ],[wire("rating","limited"),wire("command","limited"),wire("limited","slew"),wire("force","slew",undefined,"-"),
    wire("tau","slew",undefined,"-"),...carry("outside","slew","force")],
  [input("command","Force command"),output("mass","Moving mass"),output("force","Actuator force")]);
}

function control(id:string,name:string,angle:number,rate:number,drag:number){
  return component(id,name,"Position feedback with cart damping and optional swing compensation. The outer design sets the position gain.",[
    constant("error","Cart position error",0,"m"),constant("speed","Cart speed",0,velocity),
    constant("angle","Swing angle",0),constant("rate","Swing rate",0,"1/s"),
    constant("gain","Position gain",85,k),constant("drag","Speed damping",drag,damping),
    constant("sway","Angle gain",angle,N),constant("lead","Rate gain",rate,"kg*m/s"),
    read("correction","Swing correction","angle * sway + rate * lead",N),
    read("command","Force command","gain * error - drag * speed + correction",N)
  ],[...["angle","sway","rate","lead"].map(x=>wire(x,"correction")),
    wire("error","command"),wire("gain","command"),wire("correction","command"),
    wire("speed","command",undefined,"-"),wire("drag","command",undefined,"-")],
  [input("error","Position error"),input("speed","Cart speed"),input("angle","Angle"),input("rate","Swing rate"),
    input("gain","Position gain"),output("command","Force request")]);
}

function machine(){
  // theta is positive when the load is ahead of the cart. Eliminate theta''
  // from the two Lagrange equations before evaluating the accelerations.
  return component("gantry","Gantry and load","A point load on a fixed length, massless cable. The angle is in radians. No hoisting or cable elasticity.",[
    mount("drive","Cart drive","standard"),constant("request","Force request",0,N),
    constant("payload","Payload",12,"kg"),constant("length","Cable length",1,"m"),
    constant("gravity","Gravity",9.81,"m/s^2"),constant("drag","Cart drag",14,damping),constant("pivot","Pivot damping",.08,"1/s"),
    stock("position","Cart position",0,"m"),stock("speed","Cart speed",0,velocity),
    stock("angle","Swing angle",0,"1"),stock("rate","Swing rate",0,"1/s"),outside(),
    read("sine","Horizontal projection","sin(angle)"),read("cosine","Vertical projection","cos(angle)"),
    read("reaction","Cable reaction term","payload * (sine * (length * rate * rate + gravity * cosine) + pivot * length * rate * cosine)",N),
    flow("accel","Cart acceleration","(drive.force - drag * speed + reaction) / (drive.mass + payload * sine * sine)","m/s^2"),
    flow("turn","Angular acceleration","-(gravity * sine + accel * cosine) / length - pivot * rate","1/s^2"),
    flow("travel","Travel rate","speed",velocity),flow("sweep","Swing rate","rate","1/s"),
    read("load_pos","Payload position","position + length * sine","m"),
    read("load_vel","Payload speed","speed + length * rate * cosine",velocity),
    read("power","Absolute mechanical power","abs(drive.force * speed)","kg*m^2/s^3")
  ],[
    wire("request","drive.command"),wire("angle","sine"),wire("angle","cosine"),
    ...["payload","sine","length","rate","gravity","cosine","pivot"].map(x=>wire(x,"reaction")),
    ...["drive.force","reaction","drive.mass","payload","sine"].map(x=>wire(x,"accel")),
    wire("drag","accel",undefined,"-"),wire("speed","accel",undefined,"-"),
    ...["gravity","sine","accel","cosine","length","pivot","rate"].map(x=>wire(x,"turn",undefined,"-")),
    wire("speed","travel"),wire("rate","sweep"),
    ...carry("outside","travel","position"),...carry("outside","accel","speed"),
    ...carry("outside","sweep","angle"),...carry("outside","turn","rate"),
    ...["position","length","sine"].map(x=>wire(x,"load_pos")),
    ...["speed","length","rate","cosine"].map(x=>wire(x,"load_vel")),
    wire("drive.force","power"),wire("speed","power")
  ],[input("request","Command"),input("payload","Payload"),input("length","Cable length"),
    ...["position","speed","angle","rate","load_pos","load_vel","power"].map(x=>output(x,x.replace("_"," ")))]);
}

export function crane(){
  const main=component("crane","Overhead crane",
    "Move a suspended load 1.6 metres. Compare drives, feedback laws and position gain under changing payloads and cable lengths. Illustrative model only.",[
    constant("payload","Payload mass",12,"kg"),constant("length","Cable length",1,"m"),
    constant("goal","Destination",1.6,"m"),constant("gain","Position gain",85,k),
    mount("plant","Gantry","gantry"),mount("policy","Motion controller","cart"),
    read("offset","Cart error","goal - plant.position","m"),
    read("error","Payload error","abs(plant.load_pos - goal)","m"),
    read("swing","Absolute angle","abs(plant.angle)"),read("speed","Absolute load speed","abs(plant.load_vel)",velocity)
  ],[
    wire("payload","plant.payload"),wire("length","plant.length"),wire("goal","offset"),wire("plant.position","offset","Position","-"),
    wire("offset","policy.error"),wire("gain","policy.gain"),wire("plant.speed","policy.speed"),
    wire("plant.angle","policy.angle"),wire("plant.rate","policy.rate"),wire("policy.command","plant.request","Force request","+","control"),
    wire("plant.load_pos","error"),wire("goal","error"),wire("plant.angle","swing"),wire("plant.load_vel","speed")
  ],[output("error","Load error"),output("speed","Load speed"),output("swing","Swing")],[
    measure("Integrated load error","error","integral",{max:2.9}),
    measure("Peak sway in radians","swing","maximum",{max:.2}),
    measure("Final position band","error","maximum",{from:9,max:.005}),
    measure("Final speed band","speed","maximum",{from:9,max:.003}),
    measure("Peak payload speed","speed","maximum",{max:1.3}),
    measure("Absolute drive work","plant.power","integral")
  ]);
  const variant=(cost:number,d:ReturnType<typeof component>):Variant=>({id:d.id,cost,model:book(12,.05,"s",d)});
  const variants=[variant(2,drive("boost","70 N drive",70,54,.09)),variant(4,drive("heavy","110 N drive",110,56,.06)),
    variant(1,control("sway","Angle feedback",155,0,140)),variant(4,control("lead","Angle and rate feedback",210,75,150))];
  return {...book(12,.05,"s",main,machine(),drive("standard","44 N drive",44,48,.14),control("cart","Cart feedback",0,0,118)),
    family:{variants,slots:[{path:"plant.drive",options:["boost","heavy"]},{path:"policy",options:["sway","lead"]}]}};
}
