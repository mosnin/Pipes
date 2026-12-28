export type OutageBody={
  format:"fabric1.outage.v1";source:string;request:string;policy:string;rule:string;states:number;crews:number;
  degree:number;inspections:number;mean:number;horizon:number;error:number;coefficients:number[][];
  external_action_authorized:false;
};
export type OutageRecord=OutageBody&{reference:string};
export type Exposure={
  budget:number;allowed:number;chance:number;low:number;high:number;status:"over"|"within"|"unresolved";
  above:number;aboveLow:number;aboveHigh:number;conditional:number|null;external_action_authorized:false;
};
export type Tail={
  level:number;minutes:number;from:number;to:number;worst:number;low:number;high:number;
};
export type CurveLookup=Readonly<{
  horizon:number;period:number;uninterrupted:number;entirelyDown:number;area:number;
  risk(budget:number,allowed:number):Exposure;survival(minutes:number):number;tail(level:number):Tail;
}>;
export function budgetCurve(body:OutageBody):CurveLookup;
export function sealOutage(body:OutageBody):Promise<OutageRecord>;
export function outageReport(document:unknown,expected:string):Promise<CurveLookup&Readonly<{
  reference:string;source:string;policy:string;rule:string;external_action_authorized:false
}>>;
