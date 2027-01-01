import type {OutageRecord} from "./outages.mjs";
import type {Receipt,Totals} from "./clocks.mjs";

type Header={format:"fabric1.repair-metrics.v1";external_action_authorized:false};
type Target={budget:number;allowed:number;level:number};
type Rate={failPerHour:number;repairPerHour:number};
export type OutageMetrics=Header&Target&{
  kind:"outage";basis:"model";horizon:number;inspections:number;states:number;
  rows:(Pick<OutageRecord,"crews"|"degree"|"mean"|"error"|"coefficients">&{priority:number})[];
};
export type RateMetrics=Header&{
  kind:"rates";basis:Receipt["basis"];crews:number;duration:number;split:number;peak:number;sizes:number[];
  coincident:number;changes:number;fit:Totals[];test:Totals[];baseline:[number,number][];coverage:number;
};
export function outageMetrics(curves:readonly OutageRecord[],expected:readonly string[],
  target:Target):Promise<OutageMetrics>;
export function rateMetrics(totals:Receipt,expected:string,groups:readonly Rate[],
  coverage?:.9|.95|.99):Promise<RateMetrics>;
