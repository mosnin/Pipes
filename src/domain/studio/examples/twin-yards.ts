import {book,component,measure,mount,output,read} from "./helpers";
import {coolingYard} from "./cooling-yard";

// The two copies share one declaration, but their actual startup readings
// are independent. Each controller drives only the rack in its own yard.
export function twinYards(){
  const yard=coolingYard();
  const [unit,rack]=yard.definitions;
  rack.ports.push(output("draw","Electrical demand","load"));
  unit.parts.push(read("draw","Demand","north.draw + east.draw + west.draw","kwh/hour"));
  unit.ports.push(output("draw","Total demand"));
  const ranks=[22,22,14,35,27,27];
  const layouts:Record<number,number[]>={
    14:[4,3,5,1,0,2],22:[4,5,3,2,0,1],27:[5,3,4,1,2,0],35:[5,4,3,2,1,0]
  };
  unit.modes={
    format:"fabric1.modes.v1",sources:["north.rise","east.rise","west.rise","one.power","two.power","three.power"],
    targets:["north.cool","east.cool","west.cool","one.sensor","two.sensor","three.sensor"],
    broadcast:[],lock:[],exclude:[],
    basis:["east.load","north.load","west.load"].map(path=>({path,unit:"kwh/hour"})),
    signals:[{index:0,cost:1,tolerance:5},{index:2,cost:1,tolerance:5}],
    cases:[[14,35,9],[24,35,9],[14,35,24],[35,14,9],[14,9,35],[9,19,35]]
      .map((values,i)=>({values,rank:ranks[i],assignment:[...layouts[ranks[i]]]}))
  };
  return book(3,.05,"hour",
    component("campus","Twin cooling yards","Two copies choose their cooling connections independently. They draw power through one 135 kW feeder.",
      [mount("alpha","Yard A","yard"),mount("beta","Yard B","yard"),
       read("demand","Combined demand","alpha.draw + beta.draw","kwh/hour"),
       read("highest","Hottest rack","max(alpha.peak, beta.peak)","k")],
      [],[output("demand","Feeder demand"),output("highest","Hottest rack")],
      [measure("Shared feeder","demand","maximum",{max:135}),measure("Hottest rack","highest","maximum",{max:10})]),
    ...yard.definitions);
}
