import type { Definition, Variant } from "../format";
import { book, carry, component, constant, flow, input, measure, mount, outside, output, read, stock, wire } from "./helpers";

const rate="m^3/hour", tank="m^3";
const basis="One emergency call for any pump service at all three stations";
const supply={id:"supply",name:"Simultaneous pump power",unit:"kW",limit:13};
const powered=(d:Definition,power:number)=>{
  d.reservations=[{pool:"supply",own:power,mode:"concurrent"}];
  return d;
};
function motor(id:string,name:string,capacity:number,kw:number,risk:number) {
  const d=powered(component(id,name,"Ideal constant rate and simultaneous power reservation.",
    [constant("rate","Available rate",capacity,rate)],[],[output("rate","Available rate")]),kw);
  d.faults={basis,top:"trip",events:[{id:"trip",name:"Pump trip",probability:risk}],gates:[]};
  return d;
}

function bank(id:string,name:string,n:number,capacity:number,cost:number):Variant {
  const ids=["one","two","three"].slice(0,n);
  const all=powered(component(id,name,"Parallel modules add their rates. Any operating unit provides some flow.",
    [...ids.map((k,i)=>mount(k,"Pump "+(i+1),id+"_motor")),
      read("rate","Available rate",ids.map(k=>k+".rate").join(" + "),rate)],
    ids.map(k=>wire(k+".rate","rate")),[output("rate","Available rate")]),0);
  all.faults={basis,top:"lost",events:[],gates:[{id:"lost",name:"All pumps unavailable",
    threshold:n,inputs:ids.map(k=>k+".failure")}]};
  return {id,cost,model:{...book(20,.25,"hour",all,motor(id+"_motor","Parallel unit",capacity,2,.04)),pools:[{...supply}]}};
}

/** The volume check concerns normal operation at the selected demand.
 * Reliability answers a different question about losing ALL flow on a call.
 * These values are an illustrative design problem, never equipment data. */
export function pumping() {
  const names=["east","central","west"];
  const root=powered(component("district","Emergency water network",
    "Three stations draw from independent sources but share a grid. Keep 150 cubic meters in each tank through a 20 hour demand period. Compare pump implementations within the common power budget.",
    [constant("peak","District demand index",61,rate),
      ...names.map((id,i)=>mount(id,["East station","Central station","West station"][i],"station",{factor:[.82,1,1.24][i]})),
      read("minimum","Lowest reserve","min(east.volume, min(central.volume, west.volume))",tank)],
    [...names.map(id=>wire("peak",id+".request","Demand")), ...names.map(id=>wire(id+".volume","minimum","Reserve"))],
    [output("minimum","Lowest reserve")],[measure("Lowest district reserve","minimum","minimum",{min:150})]),0);
  root.faults={basis,top:"interruption",limit:.035,events:[],gates:[
    {id:"interruption",name:"A station loses all flow",threshold:1,inputs:names.map(k=>k+".failure")}
  ]};
  const station=powered(component("station","Water station",
    "A bounded outlet slows as the tank empties. The pump supplies up to local demand and an empty tank cannot deliver additional water.",
    [mount("pump","Pump set","installed"),constant("request","Demand index",61,rate),constant("factor","District share",1),
      constant("time_to_drain","Drain time",1,"hour"),read("target","Local demand","request * factor",rate),
      outside("intake","Water source"),flow("inflow","Water pumped","min(pump.rate, target)",rate,true),
      stock("volume","Reserve",350,tank,true),
      flow("outflow","Delivered flow","min(target, inflow + volume / time_to_drain)",rate,true),outside("users","Local users")],
    [...carry("intake","inflow","volume"),...carry("volume","outflow","users"),wire("pump.rate","inflow","Capacity")],
    [input("request","Demand index"),output("volume","Reserve")],
    [measure("Minimum reserve","volume","minimum",{min:150})]),0);
  station.faults={basis,top:"loss",events:[{id:"grid",name:"Grid outage",probability:.003,shared:"grid"}],
    gates:[{id:"loss",name:"Station unavailable",threshold:1,inputs:["grid","pump.failure"]}]};
  const variants:Variant[]=[
    {id:"rapid",cost:3,model:{...book(20,.25,"hour",motor("rapid","High flow pump",76,4,.025)),pools:[{...supply}]}},
    bank("duplex","Twin pump bank",2,35,5),
    bank("triplex","Triple pump bank",3,28,7)
  ];
  return {...book(20,.25,"hour",root,station,motor("installed","Existing pump",44,3,.04)),
    pools:[{...supply}],family:{variants,slots:names.map(id=>({path:id+".pump",options:variants.map(v=>v.id)}))}};
}
