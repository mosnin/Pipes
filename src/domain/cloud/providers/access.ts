import type {Condition,Observation} from "./check";

// Only these closed codes may cross the operator boundary. Never forward an
// upstream response, identifier, HTTP status, credential or toolkit inventory.
const diagnostics={
  setup:["Service settings","Configure the trusted HTTPS origins and the Admetos product client on the server."],
  workspace:["Workspace link","Link this workspace to an Admetos organization and check the current membership."],
  changed:["Workspace changed","The organization changed during the check. Open the workspace again before continuing."],
  accounts:["Accounts unavailable","Check Accounts availability and the issuer configuration. Retry after the service recovers."],
  denied:["Installation access","Accounts declined the token request. Verify the product client and ask an administrator to review the installed connections:read scope."],
  catalog:["Catalog unavailable","Check the Connections service and its registered origin. Retry when it recovers."],
  refused:["Catalog access","Connections rejected the scoped request. Check the registered audience and product grant."],
  invalid:["Catalog response","The catalog could not be validated. Check its schema and size before retrying."],
  busy:["Service limit","Pause parallel requests and retry later with one check for all tools."],
  expired:["Expired check","The result was too old or belonged to another revision. Run a fresh check."],
  unknown:["Unverified access","Access could not be confirmed. Check workspace and service availability before dispatch."]
} as const;
export type Block=keyof typeof diagnostics;
export type AccessIssue="absent"|"instant"|"unavailable";
type Status={name:string;status:Condition;reason?:AccessIssue};
type Report={tools:Status[];block?:Block};

export function issue(sample:Observation|undefined,tools:Status[]):Block|undefined{
  if(!tools.length)return;
  if(tools.some(t=>t.status==="stale"))return "expired";
  if(!tools.some(t=>t.status==="unknown"||t.status==="unconfigured"))return;
  if(sample?.block&&Object.hasOwn(diagnostics,sample.block))return sample.block;
  return sample?.result==="unconfigured"?"setup":"unknown";
}

export function detail(code:Block|AccessIssue){
  if(code==="absent")return "This toolkit is absent from the catalog. Review the slug and deployed adapter.";
  if(code==="instant")return "This is an instant service. Guarded tasks require a connected toolkit.";
  if(code==="unavailable")return "Check the workspace connection and grant access to the Fabric1 product. Personal access is separate.";
  return diagnostics[code][1];
}

export type AccessReport={
  state:"unused"|"unverified"|"missing"|"checked";
  required:number;available:number;label?:string;first?:string;
  reason?:Block|AccessIssue;action?:string;external_action_authorized:false;
};
export function accessReport({tools,block}:Report):AccessReport{
  if(!tools.length)return {state:"unused" as const,required:0,available:0,external_action_authorized:false as const};
  const available=tools.filter(t=>t.status==="available").length;
  const code=block??issue(undefined,tools);
  const blocked=tools.find(t=>t.status==="unavailable");
  const reason=code??(blocked?blocked.reason??"unavailable":undefined);
  const state=code?"unverified":blocked?"missing":"checked";
  return {state,required:tools.length,available,...(reason?{reason,action:detail(reason)}:{}),
    ...(code?{label:diagnostics[code][0]}:blocked?{first:blocked.name}:{}),
    external_action_authorized:false as const};
}

export function stages(report:Report){
  const {state,reason}=accessReport(report);
  const names=["Workspace link","Accounts installation","Connections catalog","Required toolkits"];
  const i=state==="unused"?-1:state==="checked"?4:state==="missing"?3:
    !reason||["unknown","setup","expired","busy"].includes(reason)?-1:
    reason==="workspace"||reason==="changed"?0:
    ["accounts","denied"].includes(reason)?1:2;
  return names.map((name,j)=>({name,result:j<i?"Checked":j===i?"Hold":"Unverified"}));
}
