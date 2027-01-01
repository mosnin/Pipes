import { book, carry, component, constant, flow, measure, mount, outside, output, read, stock } from "./helpers";

const unit="kwh",rate="kwh/hour";
const ports=()=>[
  {id:"charge",kind:"inflow" as const,name:"Charge",binds:"energy"},
  {id:"draw",kind:"outflow" as const,name:"Withdraw",binds:"energy"},
  output("level","Charge level","energy")
];

/** Four feeders, two local banks and one physical state after composition.
 * Defaults allow each feeder or district to run on its own. An installed
 * parent supplies the actual initial charge, which is never summed twice. */
export function microgrid(){
  const feeder=component("feeder","Site feeder",
    "Solar power enters after a short conversion delay. The load controller limits discharge at low charge.",
    [stock("energy","Local battery",40,unit,true), constant("power","Base demand",3,rate),
      constant("event","Evening demand",1.25,rate),constant("sun","Peak generation",9,rate),
      constant("period","Cycle length",24,"hour"),constant("dawn","Sunrise",6,"hour"),
      constant("horizon","Discharge horizon",1,"hour"),
      outside("solar","Solar array"),outside("load","Service"),
      read("target","Requested power","power + event * pulse(17, 5)",rate),
      flow("generation","Conversion","sun * max(0, sin(2 * pi * (time - dawn) / period))",rate,true),
      flow("supply","Served","min(target, energy / horizon)",rate,true),
      read("loss","Unserved power","target - supply",rate)],
    [...carry("solar","generation","energy",{time:.25,order:1}),...carry("energy","supply","load")],
    [...ports(),output("miss","Unserved power","loss")],
    [measure("Unserved energy","loss","integral",{max:2}),measure("Peak demand","target","maximum")]);
  const district=component("district","District",
    "A clinic and a workshop share a bank. When disconnected from the larger grid the district has 80 kWh of its own.",
    [stock("energy","District bank",80,unit,true),
      mount("clinic","Clinic","feeder",{power:3.5,sun:5,horizon:.5}),
      mount("shop","Workshop","feeder",{power:2,sun:11,horizon:2}),
      read("loss","District shortfall","clinic.miss + shop.miss",rate)],
    [],[...ports(),output("miss","District shortfall","loss")],
    [measure("Energy shortfall","loss","integral",{max:4})]);
  const grid=component("grid","Island microgrid",
    "Two districts share a common bank. The north has more solar generation. Each district keeps an independent fallback for use when separated from the grid.",
    [stock("energy","Island bank",160,unit,true),
      mount("north","North district","district",{"shop.sun":18}),
      mount("south","South district","district",{"shop.sun":4}),
      read("loss","Total shortfall","north.miss + south.miss",rate)],
    [],[output("level","Charge level","energy")],
    [measure("Energy shortfall","loss","integral",{max:8}),measure("Clinic reserve","north.clinic.energy","minimum",{min:10})]);
  grid.sharedStocks=[{stock:"energy",members:["north.charge","south.charge"]}];
  district.sharedStocks=[{stock:"energy",members:["clinic.charge","shop.charge"]}];
  return book(48,.05,"hour",grid,district,feeder);
}
