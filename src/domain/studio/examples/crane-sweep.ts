import type {Request} from "../sweep/plan";

/** Fixed independently of the final loads. Keep the measurement protocol
 * in docs/product/review/sweep-protocol.json in sync. */
export const craneSweep:Request={
  designs:153,partSize:12,finalists:12,
  study:{
    synthesis:{priority:"cost",budget:8,seed:33731},
    axes:[{path:"gain",values:[40,50,60,70,80,90,100,110,120,130,140,150,160,170,180,190]}],
    objective:{reading:0,direction:"min"},
    design:[{payload:12,length:1},{payload:24,length:1.5}],
    validation:[{payload:18,length:1.1},{payload:28,length:1.6}],
    paired:true,finer:true,maxDrift:.05
  }
};
