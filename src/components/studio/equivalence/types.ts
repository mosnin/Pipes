import type {Coordinate} from "@/domain/studio/stability/model";
import type {File} from "@/domain/studio/equivalence/record";
import type {Timed} from "@/domain/studio/equivalence/trace";
import type {Request} from "@/domain/studio/equivalence/model";

export type Query=
  |{kind:"compare";plan:Request}
  |{kind:"open";text:string}
  |{kind:"inspect";file:File;input:number;reading:number;durations?:number[]};
export type Ready={
  file:File;input:number;reading:number;
  unit:string;modes:{id:string;name:string;minimum:string;next:number[]}[];
  sources:{left:Coordinate;right:Coordinate}[];
  readings:{left:Coordinate;right:Coordinate}[];
  left:number;right:number;
  cause:null|{id:number;order:number;changes:number;left:string;right:string;gap:string;visits:{mode:string;power:number}[]};
  columns:{mode:number;parent:number;order:number;changes:number;gap:string}[];
  timed:Timed;
};
export type Answer={data:Ready}|{issue:string};
