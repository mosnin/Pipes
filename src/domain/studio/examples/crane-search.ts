import type {StudyInput} from "../study";

/** Fixed before running the reserved loads. Gain is in N/m. */
export const craneSearch:StudyInput={
  synthesis:{priority:"cost",budget:8,trials:27,seed:33731},
  axes:[{path:"gain",values:[45,130]}],
  objective:{reading:0,direction:"min"},
  design:[{payload:12,length:1},{payload:24,length:1.5}],
  validation:[{payload:20,length:1.25},{payload:26,length:1.35}],
  paired:true,finer:true,maxDrift:.05
};
