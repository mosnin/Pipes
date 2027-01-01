import type {Request} from "./model";

export function dispatchTests():Request{
  const load="east.backlog.offset",pool="east.pool.offset";
  const slower={"east.pool":"slower"};
  const tune={"east.gain":1.5};
  const hold=(duration:number)=>[{mode:"staff",duration}];
  const handoff=(t:number)=>[...hold(t),{mode:"work",duration:1}];
  return {
    designs:[
      {id:"original",group:"standard"},
      {id:"monitored",group:"standard",install:{"east.pool":"metered"}},
      {id:"reduced",settings:tune},
      {id:"delayed",install:slower},
      {id:"combined",settings:tune,install:slower}
    ],
    tests:[
      {id:"recovery",station:"north",input:pool,reading:pool,visits:hold(1),tolerance:.05,cost:1},
      {id:"response",station:"north",input:load,reading:pool,visits:hold(2),tolerance:.07,cost:2},
      {id:"staffing",station:"south",input:load,reading:pool,visits:hold(1),tolerance:.08,cost:2},
      {id:"clearance",station:"south",input:pool,reading:pool,visits:hold(2),tolerance:.07,cost:1},
      {id:"rotation",station:"west",input:load,reading:load,visits:handoff(1),tolerance:.06,cost:5},
      {id:"transfer",station:"east",input:load,reading:load,visits:handoff(2),tolerance:.06,cost:6},
      {id:"repeat",station:"central",input:load,reading:load,visits:handoff(1.5),tolerance:.08,cost:8},
      {id:"settle",station:"central",input:pool,reading:pool,visits:hold(3),tolerance:.04,cost:1},
      {id:"remote",station:"bench",input:load,reading:pool,visits:hold(2),tolerance:.04,cost:3}
    ],
    fees:{north:1,south:1,west:1,bench:1},faulty:1,missing:0,budget:20
  };
}
