import { protocolSchema, scenarioSchema } from "../format";
import { book, component, constant, measure, mount, output, flow, outside, carry, stock, wire, read } from "./helpers";

/** Three copies of one lab team share a single accelerator. Every
 * handback restores exactly the same physical state. Deciding from that
 * state alone cannot exclude a run that repeatedly grants the same team. */
export function evaluationLab() {
  const ids=["language","vision","planning"];
  const runner=component("runner","Evaluation runner",
    "A grant starts a batch. The harness reports the score. Only a recorded batch can release the device.",
    [constant("rate","Evaluation rate",8,"case/s"),constant("busy","Device busy",0),
      flow("evaluate","Throughput","rate * busy","case/s"),outside("source","Test set"),
      stock("cases","Cases evaluated",0,"case",true)],
    [wire("busy","evaluate"),wire("rate","evaluate"),...carry("source","evaluate","cases")],
    [output("cases","Cases evaluated")]);
  runner.protocol=protocolSchema.parse({
    initial:"ready",states:[{id:"ready",name:"Queued"},{id:"running",name:"Evaluating"},{id:"scored",name:"Scored"}],
    transitions:[
      {from:"ready",on:"begin",to:"running"},
      {from:"running",on:"score",to:"scored",external:true},
      {from:"scored",on:"release",to:"ready",external:true}
    ]
  });
  const review=component("review","Result log","The result is written before handback. Acknowledgement clears the slot for the next batch.",[]);
  review.protocol=protocolSchema.parse({
    initial:"empty",states:[{id:"empty",name:"Awaiting result"},{id:"written",name:"Recorded"}],
    transitions:[{from:"empty",on:"write",to:"written",external:true},{from:"written",on:"ack",to:"empty",external:true}]
  });
  const team=component("team","Evaluation team","Every copy owns a runner and a result log. Each must record results repeatedly.",
    [mount("runner","Test runner"),mount("review","Result log")],[],[output("cases","Cases evaluated","runner.cases")]);
  team.protocol=protocolSchema.parse({
    sync:[{id:"start",name:"Start batch",members:["runner.begin"]},
      {id:"score",name:"Record batch",members:["runner.score","review.write"]},
      {id:"release",name:"Return device",members:["runner.release","review.ack"]}],
    rules:[{id:"served",name:"Result recorded",kind:"recur",when:[{path:"review",state:"written"}]}]
  });
  const lab=component("lab","Shared evaluation lab",
    "Three teams need one accelerator. Any grant alone can starve two teams. In States, open Progress policy and choose a service cycle to bound every team’s wait.",
    [mount("language","Language","team"),mount("vision","Vision","team",{"runner.rate":5}),
      mount("planning","Planning","team",{"runner.rate":3}),
      read("cases","Evaluated cases","language.cases + vision.cases + planning.cases","case")],
    ids.map(id=>wire(id+".cases","cases")),[output("cases","Cases evaluated")],
    [measure("Total evaluations","cases"),...ids.map(id=>measure("Cases · "+id,id+".runner.cases"))]);
  lab.protocol=protocolSchema.parse({
    initial:"free",states:[{id:"free",name:"Accelerator available"},...ids.map(id=>({id,name:"Leased to "+id}))],
    transitions:ids.flatMap(id=>[
      {from:"free",on:"take_"+id,to:id},{from:id,on:"reset_"+id,to:"free",external:true}
    ]),
    sync:ids.flatMap(id=>[
      {id:"grant_"+id,name:"Grant to "+id,members:["take_"+id,id+".start"]},
      {id:"return_"+id,name:"Hand back from "+id,members:["reset_"+id,id+".release"]}
    ]),
    rules:ids.map(id=>({id:"lease_"+id,name:"Require a lease for "+id,kind:"forbid",
      when:[{path:id+".runner",state:"ready",not:true},{state:id,not:true}]}))
  });
  const data=book(12,.05,"s",lab,team,runner,review);
  data.pools=[{id:"accelerator",name:"Shared accelerator",unit:"GPU",limit:1}];
  for(const d of data.definitions) d.reservations=[{pool:"accelerator",mode:d===lab?"exclusive":"concurrent",own:d===runner?1:0}];
  data.scenarios=[scenarioSchema.parse({
    id:"two_rounds",name:"Two rounds with contention",period:.1,
    note:"Language requests the device again while vision is due. Deny both repeat attempts. Each granted batch runs for one simulated second before the score arrives.",
    couplings:ids.map(id=>({machine:id+".runner",state:"running",parameter:id+".runner.busy",value:1})),
    commands:[...ids,...ids].flatMap((id,i)=>[
      ...(id==="vision" ? [{event:"grant_language",at:i*2,expect:"block"}] : []),
      {event:"grant_"+id,at:i*2+.2},{event:id+".score",at:i*2+1.2},{event:"return_"+id,at:i*2+1.6}
    ])
  })];
  return data;
}

/** The two sites reuse one locally reviewed lab. Each has its own
 * memory. Without a parent contract, an adversarial interleaving can
 * keep granting all three slots to a single site forever. */
export function evaluationFleet() {
  const local=evaluationLab();
  const lab=local.definitions[0], sites=["east","west"], ids=["language","vision","planning"];
  const spec=lab.protocol!;
  spec.rotation={id:"service_cycle",goals:ids.map(id=>id+".served")};
  spec.blocks=ids.flatMap((due,i)=>ids.filter(id=>id!==due).map(id=>({
    event:"grant_"+id,when:[{path:"service_cycle",state:"wait_"+(i+1)}]
  })));
  const fleet=component("fleet","Evaluation fleet",
    "Two labs run the same reviewed policy independently. One can still starve the other. In States, compare service cycles across all six teams.",
    [mount("east","East lab","lab"),mount("west","West lab","lab",{"planning.runner.rate":4}),
      read("cases","Total cases","east.cases + west.cases","case")],
    [wire("east.cases","cases"),wire("west.cases","cases")],[output("cases","Total cases")],
    [measure("All sites","cases")]);
  fleet.reservations=[{pool:"accelerator",mode:"concurrent",own:0}];
  const data=book(12,.05,"s",fleet,...local.definitions);
  data.pools=[{id:"accelerator",name:"Fleet accelerators",unit:"GPU",limit:2}];
  data.scenarios=[scenarioSchema.parse({
    id:"handover",name:"Overlapping leases",period:.1,
    note:"After each east score the west lab starts its corresponding batch. The lease windows overlap across sites. No second east round should begin before the final west grant.",
    couplings:sites.flatMap(site=>local.scenarios![0].couplings.map(c=>({...c,machine:site+"."+c.machine,parameter:site+"."+c.parameter}))),
    commands:ids.flatMap((id,i)=>[
      {event:"east.grant_"+id,at:i*4+.2},{event:"east."+id+".score",at:i*4+1.2},
      {event:"west.grant_"+id,at:i*4+1.4},{event:"east.return_"+id,at:i*4+1.6},
      {event:"west."+id+".score",at:i*4+2.4},{event:"west.return_"+id,at:i*4+2.8}
    ])
  })];
  return data;
}
