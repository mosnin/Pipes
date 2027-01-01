import { book, component, constant, measure, mount, output, read, wire } from "./helpers";

/** A fault model concerns one demand across replicated sites. It is
 * independent of the healthy-path throughput arithmetic below. All incident
 * probabilities and mitigation costs are illustrative, never fleet data. */
export function inferenceService() {
  const basis="One inference request at peak load";
  const unit="job/s";
  const root=component("service","Replicated inference service",
    "Each site has three replicas and needs two responses. Requests can use either site. Both sites share identity. The separate capacity equations assume a healthy site and balanced work.",
    [mount("east","East site","site"),mount("west","West site","site"),
     constant("peak","Peak demand",120,unit),
     read("margin","Single site headroom","min(east.rate, west.rate) - peak",unit)],
    [wire("east.rate","margin"),wire("west.rate","margin"),wire("peak","margin","Demand","-")],
    [output("margin","Failover headroom")],
    [measure("Remaining rate after failover","margin","minimum",{min:0})]);
  root.faults={basis,top:"down",limit:.0015,
    events:[{id:"ingress",name:"Routing outage",probability:.001,
      mitigation:{name:"Independent ingress",cost:4,probability:.0002}}],
    gates:[{id:"regions",name:"Both sites lost",threshold:2,inputs:["east.failure","west.failure"]},
      {id:"down",name:"Request failure",threshold:1,inputs:["ingress","regions"]}]};
  const nodes=["alpha","beta","gamma"];
  const site=component("site","Inference site",
    "Two of three replicas must answer. A local power loss or a shared identity outage can prevent all three responses.",
    [...nodes.map((id,i)=>mount(id,"Replica "+(i+1),"replica")),
      read("rate","Healthy request capacity","(alpha.rate + beta.rate + gamma.rate) / 2",unit)],
    nodes.map(id=>wire(id+".rate","rate")),[output("rate","Request rate")]);
  site.faults={basis,top:"unavailable",
    events:[{id:"access",name:"Identity outage",shared:"identity",probability:.002,
        mitigation:{name:"Independent identity fallback",cost:5,probability:.0001}},
      {id:"power",name:"Power loss",probability:.015,mitigation:{name:"Independent feed",cost:3,probability:.004}}],
    gates:[{id:"quorum",name:"Quorum lost",threshold:2,inputs:nodes.map(k=>k+".failure")},
      {id:"unavailable",name:"Site unavailable",threshold:1,inputs:["access","power","quorum"]}]};
  const replica=component("replica","Inference replica","Local compute and storage can fail independently on demand.",
    [constant("rate","Replica throughput",100,unit)],[],[output("rate","Replica throughput")]);
  replica.faults={basis,top:"timeout",
    events:[{id:"timeout",name:"Replica timeout",probability:.04,mitigation:{name:"Reserve compute",cost:1,probability:.01}}],
    gates:[]};
  return book(60,1,"s",root,site,replica);
}
