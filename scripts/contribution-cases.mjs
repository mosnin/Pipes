// Replay small adversarial games against direct enumeration in Python.
import { createJiti } from "jiti";
import { resolve } from "node:path";

const loader = createJiti(import.meta.url,{ alias:{"@":resolve("src")} });
const { orderPlan } = await loader.import("../src/domain/studio/contributions/orders.ts");
const { allocation } = await loader.import("../src/domain/studio/contributions/values.ts");

const tree = [
  "plant.a.t", "plant.a.v", "plant.b.h", "plant.b.x", "plant.c", "land", "east.c", "east.d"
];
let seed = 1479;
function next() {
  seed = (Math.imul(seed,1664525)+1013904223)>>>0;
  return seed;
}
function send(paths, grouping) {
  const plan = orderPlan(paths,grouping);
  const n = paths.length;
  // Mixed signs, higher orders, a dummy setting, a constant and a pure joint gain.
  const samples = [
    Array.from({length:2**n},()=>next()%201-100),
    Array.from({length:2**n},(_,i)=>i === 2**n-1 ? 120 : -4),
    Array.from({length:2**n},(_,i)=>((i >> 1)*7)%53),
    Array.from({length:2**n},()=>1)
  ];
  for (const table of samples) {
    const masks = plan.masks.map(Number);
    const values = masks.map(k=>table[k]);
    const { rows,pairs,error } = allocation(plan,values);
    console.log(JSON.stringify({ paths, grouping, table, masks, orders:plan.orders, error, rows, pairs }));
  }
}

for (let n=1; n<=8; n++) {
  send(tree.slice(0,n),"nested");
  send(tree.slice(0,n),"flat");
}
for (let t=0;t<46;t++) {
  const n=2+next()%6;
  const addresses = Array.from({length:n},(_,i)=>{
    const depth=next()%4;
    const parent=Array.from({length:depth},()=>"p"+(next()%3));
    return [...parent,"x"+i].join(".");
  });
  send(addresses,"nested");
}
