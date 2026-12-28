import {placementSpace} from "./space";
import {jointAxes} from "./joint";
import {experiment,type StudySpec} from "../study";
import {type Assembly} from "../assemble";
import {fail} from "../format";

/** Run ordinary preflight, crossing no simulation boundary. The first
 * progress item includes every reserved pair that might be needed. */
export function architecturePlan(a:Assembly,spec:StudySpec){
  if(!spec.synthesis||!a.book.family)fail("Choose an implementation library and a synthesis request.");
  const first=experiment(a,spec).next();
  if(first.done||first.value.index!==0||first.value.phase!=="design")fail("Expected design screening first.");
  const axes=jointAxes(a,spec.axes,[...spec.design,...spec.validation]);
  const space=placementSpace(a.book.family,spec.synthesis.budget,axes);
  const count=space.affordable>BigInt(spec.synthesis.trials)?spec.synthesis.trials:Number(space.affordable);
  return {positions:a.book.family.slots.length,levels:axes.map(x=>x.values.length),total:String(space.total),
    affordable:String(space.affordable),designs:count,complete:BigInt(count)===space.affordable,
    ceiling:space.cap,screening:count*2*spec.design.length,reserved:4*spec.validation.length,runs:first.value.total};
}
