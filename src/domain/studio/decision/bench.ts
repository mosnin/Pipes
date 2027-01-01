import type { DecisionInput } from "./simulate";

// Four plausible racks. Bring the simulated outlet into the target band
// after 0.85 hours. A cheap temperature test tells the agent which heat
// removal measurement to request next. Each test starts a separate trial.
export function commissioning():DecisionInput {
  const worlds=[[.6,2.4],[.8,1.6],[1,1.6],[1,2.4]].map(([capacity,transfer])=>({
    "rack.body.capacity":capacity,"loop.transfer":transfer
  }));
  const temperature={path:"outlet",unit:"k"};
  const heat={path:"loop.removed",unit:"kwh/hour"};
  return {worlds,actions:[19.9,15.7,17.2,22.1].map(load=>({load,speed:1})),
    timeUnit:"hour",budget:3,target:{...temperature,at:.85,min:300.95,max:301.35},
    tests:[
      {...temperature,at:2,tolerance:1,cost:1,settings:{load:20,speed:1}},
      {...heat,at:.1,tolerance:.5,cost:2,settings:{load:20,speed:1}},
      {...heat,at:1.7,tolerance:.25,cost:2,settings:{load:20,speed:1}}
    ]};
}
