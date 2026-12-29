import type {Admissions,Counts} from "../../../integrations/fabric1/work-mix.mjs";

export type MixRow={label:string;before:Counts;after:Counts;weight:number};
export type Demo="reversal"|"fleet"|"gaps";
const cases:Record<Demo,Array<[string,Counts,Counts]>>={
  reversal:[
    ["Simple",[50,40,0],[80,60,0]],
    ["Complex",[50,20,0],[20,6,0]]
  ],
  fleet:[
    ["Intake",[100,55,0],[80,60,0]],
    ["Research",[60,36,0],[80,50,0]],
    ["Escalation",[40,28,0],[40,20,0]]
  ],
  gaps:[
    ["Queue",[60,42,3],[70,54,4]],
    ["Manual",[25,16,0],[30,19,2]],
    ["Schedule",[15,11,0],[0,0,0]]
  ]
};
export function mixExample(id:Demo):MixRow[]{
  return structuredClone(cases[id]).map(([label,before,after])=>({label,before,after,weight:before[0]}));
}
export const admissions=(rows:MixRow[]):Admissions=>({
  format:"fabric1.admissions.v1",groups:rows.map(({before,after})=>({before:[...before],after:[...after]}))
});
