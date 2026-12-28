export type ClockState="U"|"Q"|"R"|"?";
export type ClockChange=[number,number,ClockState];
export type Layout={
  request:string;sizes:number[];crews:number;duration:number;split:number;basis:"synthetic"|"observed";
};
export type Log=Layout & {format:"fabric1.clock-log.v1";initial:string;changes:ClockChange[]};
export type Totals=[number,number,number,number,number,number];
export type Receipt=Layout & {
  format:"fabric1.clock-totals.v1";fit:Totals[];test:Totals[];peak:number;coincident:number;
  changes:number;log:string;reference:string;external_action_authorized:false;
};
export function tallyClocks(input:unknown):Promise<Receipt>;
export function checkClocks(input:unknown,expected:string):Promise<Receipt>;
