import {book,carry,component,constant,flow,measure,mount,outside,output,read,stock,wire} from "./helpers";
import type {Limits} from "../invariance/model";

const energy="kwh",power="kwh/hour",mass="kwh/k",conductance=power+"/k";
export function heatLoop(){
  const source=book(4,.025,"hour",
    component("plant","Shared cooling loop",
      "Two racks reject heat into one return loop. Check both rack limits and the common coolant while the heat loads and heat transfer coefficients change.",
      [mount("hall","Compute hall"),constant("pump","Pump multiplier",1.5),
        constant("ambient","Ambient rise",2,"k"),constant("sink","Cooler conductance",9,conductance),
        constant("capacity","Coolant thermal mass",4,mass),
        stock("coolant","Coolant heat",8,energy,true),read("temperature","Coolant rise","coolant / capacity","k"),
        flow("east","East heat transfer","pump * hall.east_gain * (hall.east_rise - temperature)",power),
        flow("west","West heat transfer","pump * hall.west_gain * (hall.west_rise - temperature)",power),
        flow("rejection","Heat to environment","sink * (temperature - ambient)",power),outside()],
      [...carry("hall.east_draw","east","coolant"),...carry("hall.west_draw","west","coolant"),
        ...carry("coolant","rejection","outside"),
        wire("temperature","east",undefined,"-"),wire("temperature","west",undefined,"-")],
      [output("temperature","Coolant rise")],
      [measure("Coolant rise ≤ 12 K","temperature","maximum",{max:12})]),
    component("hall","Compute hall","Both installed racks use the same definition with separate loads, thermal mass and conductance.",
      [mount("east","East rack","rack",{load:24,capacity:2,conductance:2}),
        mount("west","West rack","rack",{load:12,capacity:1,conductance:1})],[],
      ["east","west"].flatMap((id,i)=>{
        const title=i?"West":"East";
        return [{id:id+"_draw",name:title+" heat",kind:"outflow" as const,binds:id+".draw"},
          output(id+"_gain",title+" transfer",id+".gain"),output(id+"_rise",title+" rise",id+".rise")];
      })),
    component("rack","Rack","Temperature rise above a common reference equals stored heat divided by thermal mass.",
      [constant("load","Heat load",12,power),constant("capacity","Thermal mass",1,mass),
        constant("conductance","Clean conductance",1,conductance),constant("efficiency","Transfer efficiency",.9),
        read("gain","Effective conductance","conductance * efficiency",conductance),
        outside("supply","Compute load"),flow("heating","Heat generation","load",power,true),
        stock("heat","Stored heat",12,energy,true),read("rise","Rack rise","heat / capacity","k")],
      carry("supply","heating","heat"),[{id:"draw",name:"Exchange with coolant",kind:"outflow",binds:"heat"},
        output("rise","Rack rise"),output("gain","Effective conductance")],
      [measure("Rack rise ≤ 30 K","rise","maximum",{max:30})]));
  const [plant,hall,rack]=source.definitions;
  plant.operating={tune:{...heatLimits.tune!},stocks:[{path:"coolant",lo:0,hi:48}],
    inputs:[{path:"ambient",lo:0,hi:4}],outputs:[{path:"temperature",lo:0,hi:12}]};
  hall.operating={stocks:[{path:"east.heat",lo:0,hi:60},{path:"west.heat",lo:0,hi:30}],
    inputs:[{path:"east.load",lo:12,hi:32.4},{path:"west.load",lo:6,hi:15.84}]};
  rack.operating={inputs:[{path:"efficiency",lo:.8,hi:1}],outputs:[{path:"rise",lo:0,hi:30}]};
  return source;
}
export function adaptiveCooling(){
  const source=heatLoop();
  const root=source.definitions[0];
  root.name="Adaptive cooling";
  root.note="The warmer return loop has no fixed pump setting. Use rack efficiency readings to coordinate heat transfer with the shared return.";
  root.operating!.inputs![0].hi=5.5;
  return {...source,adaptive:{horizon:.25,tolerance:.005,depth:2,sensors:["east","west"].map((side,i)=>({
    path:"hall."+side+".efficiency",cuts:[.9],error:.005,drift:.02,cost:i===0?2:1
  }))}};
}
export const heatLimits:Limits={
  stocks:[{path:"hall.east.heat",lo:0,hi:60},{path:"hall.west.heat",lo:0,hi:30},{path:"coolant",lo:0,hi:48}],
  inputs:[{path:"hall.east.load",lo:12,hi:32.4},{path:"hall.west.load",lo:6,hi:15.84},
    {path:"hall.east.efficiency",lo:.8,hi:1},{path:"hall.west.efficiency",lo:.8,hi:1},{path:"ambient",lo:0,hi:4}],
  outputs:[{path:"temperature",lo:0,hi:12},{path:"hall.east.rise",lo:0,hi:30},{path:"hall.west.rise",lo:0,hi:30}],
  tune:{path:"pump",lo:.5,hi:2},settings:{}
};
