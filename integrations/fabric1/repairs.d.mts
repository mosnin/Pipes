export type PriorityLookup={
  step:number;state:number;rule:string;teams:number[];external_action_authorized:false;
};
export function repairPolicy(document:unknown,expected:string):Readonly<{
  source:string;path:string;ref:string;digest:string;groups:readonly string[];
  states:number;crews:number;reviews:number;periodHours:number;
  choice(step:number,counts:number[]):PriorityLookup;
}>;
