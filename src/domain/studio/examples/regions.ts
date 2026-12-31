import type {Definition,Variant} from "../format";
import {book,carry,component,constant,flow,input,measure,mount,output,outside,read,stock,wire} from "./helpers";

const rate="job/hour";
const supply={id:"power",name:"Power across regions",unit:"W",limit:50_000};
function powered(def:Definition,power=0){
  def.reservations=[{pool:supply.id,own:Math.round(power*1000),mode:"concurrent"}];
  return def;
}
function server(id:string,value:number,power:number){
  return powered(component(id,value+" jobs/h","One interchangeable processing unit.",
    [constant("rate","Service capacity",value,rate)],[],[output("rate","Service capacity")]),power);
}
function option(id:string,value:number,power:number,cost:number):Variant{
  return {id,cost,model:{...book(6,.25,"hour",server(id,value,power)),pools:[{...supply}]}};
}

/** Four copies of a region share one definition. Each contains eight
 * independently replaceable units. Only the queues are dynamic. The rates
 * describe expected workload, not observed inference performance. */
export function regions(){
  const sites=["north","east","south","west"];
  const units=Array.from({length:8},(_,i)=>"unit"+(i+1));
  const region=powered(component("region","Serving region",
    "Requests enter the queue. Spare capacity clears the initial backlog with a one-hour response time.",
    [...units.map((id,i)=>mount(id,"Processor "+(i+1),"installed")),
      read("capacity","Combined capacity",units.map(id=>id+".rate").join(" + "),rate),
      constant("incoming","Local demand",92,rate),constant("lag","Clearing time",1,"hour"),
      stock("queue","Pending work",12,"job",true),outside("clients","Clients"),outside("delivery","Completed jobs"),
      flow("arrivals","Requests","incoming",rate,true),
      flow("done","Processed","min(capacity, incoming + queue / lag)",rate,true)],
    [...units.map(id=>wire(id+".rate","capacity")),wire("incoming","arrivals"),wire("capacity","done"),
      wire("queue","done"),...carry("clients","arrivals","queue"),...carry("queue","done","delivery")],
    [input("incoming","Demand"),output("queue","Backlog")],
    [measure("Remaining queue","queue","end",{max:2})]));
  const root=powered(component("network","Regional inference service",
    "Choose processors for four regions. Clear each queue to two jobs or fewer in six hours within the common power limit. Rates, power and cost are illustrative.",
    [constant("load","Average demand per region",92,rate),constant("shift","Route fraction east",.03),
      read("eastbound","Eastern demand","load * (1 + shift)",rate),read("westbound","Western demand","load * (1 - shift)",rate),
      ...sites.map(id=>mount(id,id[0].toUpperCase()+id.slice(1),"region")),
      read("worst","Largest queue","max(max(north.queue, south.queue), max(east.queue, west.queue))","job")],
    [wire("load","eastbound"),wire("load","westbound"),wire("shift","eastbound"),wire("shift","westbound",undefined,"-"),
      ...sites.map(id=>wire(id==="east"?"eastbound":id==="west"?"westbound":"load",id+".incoming")),
      ...sites.map(id=>wire(id+".queue","worst"))],
    [output("worst","Largest queue")],[measure("Worst remaining queue","worst","end",{max:2})]));
  const variants=[option("eco",12,1.2,1),option("plus",14,1.55,3),option("fast",16,2,6)];
  return {...book(6,.25,"hour",root,region,server("installed",10,1)),pools:[{...supply}],
    family:{variants,slots:sites.flatMap(site=>units.map(id=>({path:site+"."+id,options:variants.map(v=>v.id)})))}};
}

export const regionsSweep={
  "designs": 4097,
  "partSize": 31,
  "finalists": 12,
  "study": {
    "synthesis": {
      "priority": "cost",
      "seed": 920881
    },
    "objective": {
      "reading": 4,
      "direction": "min"
    },
    "design": [
      {
        "load": 92,
        "shift": 0.03
      },
      {
        "load": 94,
        "shift": -0.03
      }
    ],
    "validation": [
      {
        "load": 96,
        "shift": 0.05
      }
    ],
    "paired": true,
    "finer": true,
    "maxDrift": 0.01
  }
} satisfies import("../sweep/plan").Request;
