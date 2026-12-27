import type { Version } from "@/domain/cloud/records";
import { composeSystems, type Hierarchy } from "@/domain/cloud/hierarchy";
import { planOf, type Plan, type TaskInput } from "@/domain/cloud/plan";
import { refineSystems } from "@/domain/cloud/feedback";
import { checkedJson } from "@/domain/cloud/rule";

const services = ["Economy","Priority","Direct"];
const routes = [
  [-20,-3,8], [-17,6,8], [8,10,28], [-2,15,18], [0,12,18], [-11,-2,14],
  [-16,1,21], [-16,-5,-2], [3,12,28], [-4,2,9], [-9,3,13], [10,5,18],
];
// A second deck, sealed off from the cutoff study. Forecasts include
// near misses, bad estimates in either direction, and a parcel that
// needs the fastest service even though a cheaper one looks close.
const freshRoutes = [
  [-1,9,24],[-12,-2,7],[14,20,31],[-2,6,12],[-4,11,15],[1,14,20],
  [-19,-6,9],[-1,5,21],[-7,-1,14],[4,9,16],[-6,2,5],[-3,-6,3],
];
export const sampleShipment = (i:number, fresh=false) => JSON.stringify({
  shipment: "PK-" + ((fresh?701:501)+i), dueMinutes:60, offers:services.map((service,j) =>
    ({service,price:[8,14,23][j],expectedMinutes:60-(fresh?freshRoutes:routes)[i][j]}))
});

/** Only registration sees the separate synthetic observations. The team
 * responds to packets containing the forecast and permitted results. */
export function shipmentCases(fresh=false) {
  const observedMinutes = fresh ? [
    [63,53,32],[69,58,47],[51,47,35],[65,55,53],[67,54,37],[62,49,38],
    [71,65,57],[59,56,41],[69,65,43],[51,44,41],[69,61,48],[63,63,58],
  ] : [
    [83,66,54],[71,56,43],[56,51,33],[58,48,45],[60,53,44],[69,63,48],
    [73,60,44],[85,63,59],[64,51,39],[65,56,45],[57,57,39],[49,54,43]
  ];
  return observedMinutes.map((actual,i) => ({
    input:sampleShipment(i,fresh),expected:services[actual.findIndex(minutes=>minutes<=60)]
  }));
}

const policy = { attempts:1, budgetMicros:50_000, deadlineMs:600_000, target:.9 };
export function dispatchNetwork(save:(plan:Plan,origin?:{hierarchy:Hierarchy;sources:string[]})=>Version) {
  const make=(name:string,tasks:TaskInput[]) => save(planOf({name,goal:name,tasks,policy}));
  const work=(id:string,title:string,role:string,instructions:string,costMicros:number):TaskInput => ({
    id,title,role,instructions,costMicros,durationMs:9000,failureRate:0
  });
  const rank = make("Offer ranking",[work("rank","Order available offers","Dispatch planner",
    "Choose the cheapest service first. On revision follow the next service in the timing review.",1800)]);
  const pick = make("Service selection",[work("pick","Return a service","Dispatcher",
    "Return just the selected service name from the ranked offer.",900)]);
  const combined = composeSystems({name:"Dispatch desk",goal:"Propose a shipping service.",policy,wiring:{
    parts:[{id:"offers",version:rank.id},{id:"decision",version:pick.id}],
    links:[{from:"offers",to:"decision",mode:"results"}]
  }},[rank,pick]);
  const maker = save(combined.plan,combined);
  const judge = make("Arrival check",[
    work("forecast","Check arrival against cutoff","Arrival analyst","Read the proposed service. Use only the forecast to estimate the minutes remaining on delivery.",2100),
    {...work("grade","Issue a timing review","Service reviewer","Return JSON with integer margin in minutes and the next more expensive service if a revision is required.",1100),needs:["forecast"]}
  ]);
  const spec = {name:"Delivery promise",goal:"Choose the least expensive service that can deliver each parcel within one hour.",policy,
    feedback:{build:{version:maker.id,input:"part1_t1",output:"part2_t1"},review:{version:judge.id,input:"forecast",output:"grade"},
      accept:{field:"margin",op:"gte" as const,value:0},rounds:3,separate:true}};
  const result = refineSystems(spec,[maker,judge]);
  const loop = save(result.plan,result);
  return {system:loop.id,build:maker.id,review:judge.id,versions:[rank.id,pick.id,maker.id,judge.id]};
}

/** The simulation recognizes only the example teams and uses the very
 * same work packets as a connected agent. It never sees expected answers. */
export function dispatchReply(role:string, input:string, results:string[]) {
  const payload=checkedJson(input);
  if (!payload || typeof payload!=="object" || !("offers" in payload) || !Array.isArray(payload.offers) ||
    !("dueMinutes" in payload) || !Number.isSafeInteger(payload.dueMinutes)) return;
  type Offer={service:string;price:number;expectedMinutes:number};
  const valid=(value:unknown):value is Offer => !!value && typeof value==="object" &&
    "service" in value && typeof value.service==="string" && services.includes(value.service) &&
    "price" in value && Number.isSafeInteger(value.price) &&
    "expectedMinutes" in value && Number.isSafeInteger(value.expectedMinutes);
  const offers=payload.offers.filter(valid).sort((a,b)=>a.price-b.price);
  if (!offers.length) return;
  if (role==="Dispatch planner") {
    const last=results[1] && checkedJson(results[1]);
    return last && typeof last==="object" && "next" in last && typeof last.next==="string" && services.includes(last.next)
      ? last.next : offers[0].service;
  }
  if (role==="Dispatcher" || role==="Service reviewer") return results[0];
  if (role==="Arrival analyst") {
    const index=offers.findIndex(row=>row.service===results[0]);
    if (index<0) return;
    const margin=Number(payload.dueMinutes)-offers[index].expectedMinutes;
    return JSON.stringify({margin,next:offers[index+1]?.service??offers[index].service,
      note:margin<0 ? "Expected "+(-margin)+" min late" : "Expected on time"});
  }
}
