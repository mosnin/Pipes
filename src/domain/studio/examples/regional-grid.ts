import {book,component,mount} from "./helpers";
import {twinYards} from "./twin-yards";

export function regionalGrid(groups=4,sites=3){
  const campus=twinYards();
  const rack=campus.definitions.find(d=>d.id==="rack")!;
  rack.reservations=["grid","reserve"].map(pool=>({pool,own:"load",mode:"concurrent"}));
  const zone=component("zone","Power district","All sites in one district share the same backup feed.",
    Array.from({length:sites},(_,i)=>mount("site"+(i+1),"Site "+(i+1),campus.root)));
  const region=component("region","Regional power system",
    "All sites draw from the regional grid. A single mobile reserve covers one entire district at a time.",
    Array.from({length:groups},(_,i)=>mount("zone"+(i+1),"District "+(i+1),zone.id)));
  region.reservations=[{pool:"grid",own:0,mode:"concurrent"},{pool:"reserve",own:0,mode:"exclusive"}];
  return {...book(3,.05,"hour",region,zone,...campus.definitions),
    pools:[{id:"grid",name:"Regional grid",unit:"kwh/hour",limit:groups*sites*124},
      {id:"reserve",name:"Mobile reserve",unit:"kwh/hour",limit:sites*126}]};
}
