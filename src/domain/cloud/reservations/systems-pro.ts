import type {Calendar,Pool} from "./solve";

/** Compare the committed slot maxima with Systems Pro. This file
 * carries anonymous row numbers and declared amounts only. It can
 * verify the sums independently, not prove that a controller works. */
export function poolObligations(input:Pool,c:Calendar) {
  const key=(i:number)=>"slot_"+i;
  const limits=Object.fromEntries(c.load.map((_,i)=>[key(i+1),input.capacity]));
  const nodes=Object.fromEntries(c.rows.map((row,i)=>{
    const uses=Object.fromEntries(row.reserve.map((n,t)=>[key(t+row.start),n]));
    return ["cell_"+(i+1),{uses}];
  }));
  return {schema:"systems.composition.v1",case:"fabric1_pool_"+input.unit,revision:1,limits,nodes,evidence:{}};
}
