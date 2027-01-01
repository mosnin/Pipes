import type {StudyInput} from "../study";
import type {Policy} from "./policy";

export type Cases=Pick<StudyInput,"design"|"validation"|"objective"|"maxDrift">;

export function sizingStudy(policy:Policy,rank:string,cases:Cases={}):StudyInput{
  const {design,validation,objective,maxDrift}=cases;
  return {sizing:{policy,rank},synthesis:{priority:"cost",trials:2,ranks:[rank]},paired:true,finer:true,
    ...(design?{design}:{}),...(validation?{validation}:{}),...(objective?{objective}:{}),
    ...(maxDrift===undefined?{}:{maxDrift})};
}
