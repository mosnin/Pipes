import manifest from "../../../../public/.well-known/admetos-app.json";
import {canonical,inventory,type AssignmentBook,type Inventory} from "../../../../integrations/fabric1/assignment.mjs";

export {manifest};
const keys=["product","scope","agent","published","subscribed","objects","tools"] as const;
type Section=typeof keys[number];
export const titles:Record<Section,string>={
  product:"Product and endpoints",scope:"Account scopes",agent:"Agent scopes",
  published:"Published events",subscribed:"Event subscriptions",objects:"Object types",tools:"MCP tools"
};
type Row={key:Section;missing:string[];changed:string[];extra:number;repeated:number;reordered:boolean};
type Gate="matched"|"different"|"unavailable"|"unchecked";
type Evidence="public"|"file"|"baseline"|"candidate";
type Mark={source:Evidence;at:number;accounts:Gate;service:Gate};
export type Observation=Mark&{
  format:"fabric1.installation.v1";candidate:string;sections:Row[];external_action_authorized:false;
};
export type Receipt=Observation&{reference:string};

type Entry={name:string;data:unknown};
const isRecord=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==="object"&&!Array.isArray(v);
function requireThat(ok:unknown,note="Select a Fabric1 declaration file or a checked installation report."):asserts ok{
  if(!ok)throw Error(note);
}
function list(values:unknown,id?:string):Entry[]{
  requireThat(Array.isArray(values)&&values.length<=4096,"A contract list is missing or too large.");
  return values.map(data=>{
    const name=id&&isRecord(data)?data[id]:data;
    requireThat(typeof name==="string"&&name.length>0&&name.length<=256,"Check the identifiers in the manifest.");
    return {name,data};
  });
}

function divide(value:unknown):Record<Section,Entry[]>{
  requireThat(isRecord(value)&&value.id==="pipes"&&isRecord(value.auth)&&
    isRecord(value.events)&&isRecord(value.mcp),"Choose a declaration for the pipes product.");
  const {auth,events,mcp,objects,...rest}=value;
  const {scopes,agents,...callbacks}=auth;
  requireThat(isRecord(agents));
  const {scopes:agentScopes,...agentConfig}=agents;
  const {publishes,subscribes,...eventConfig}=events;
  const {tools,url,...transport}=mcp;
  return {
    product:[
      {name:"Product identity",data:rest},
      {name:"OAuth endpoints",data:callbacks},
      {name:"Agent registration",data:agentConfig},
      {name:"Event registration",data:eventConfig},
      {name:"MCP endpoint",data:{url,...transport}}
    ],
    scope:list(scopes),agent:list(agentScopes),
    published:list(publishes,"type"),subscribed:list(subscribes,"filter"),
    objects:list(objects,"kind"),tools:list(tools,"name")
  };
}
const expectedTable=divide(manifest);
export const names=Object.fromEntries(keys.map(k=>[k,expectedTable[k].map(v=>v.name)])) as Record<Section,string[]>;
const fingerprint=async(value:unknown)=>{
  const bytes=new TextEncoder().encode(canonical(value));
  const data=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(data),v=>v.toString(16).padStart(2,"0")).join("");
};

export function compareDeclaration(value:unknown):Row[]{
  try{
    const observed=divide(value);
    return keys.map(key=>{
      const expected=expectedTable[key],entries=observed[key],index=new Map<string,Entry>();
      const repeated=new Set<string>();
      let duplicates=0;
      for(const entry of entries){
        if(index.has(entry.name)){
          repeated.add(entry.name);duplicates++;
        }else index.set(entry.name,entry);
      }
      const missing:string[]=[],changed:string[]=[];
      let extra=index.size;
      for(const {name,data} of expected){
        const actual=index.get(name);
        if(!actual)missing.push(name);
        else{
          extra--;
          if(repeated.has(name)||canonical(data)!==canonical(actual.data))changed.push(name);
        }
      }
      return {key,missing,changed,extra,repeated:duplicates,
        reordered:!missing.length&&!extra&&!duplicates&&entries.some((v,i)=>v.name!==expected[i].name)};
    });
  }catch{throw Error("Choose a complete Fabric1 manifest with valid registration, events, objects and MCP tools.");}
}

export function drift(row:Row){
  return !!(row.missing.length||row.changed.length||row.extra||row.repeated||row.reordered);
}

export async function observe(value:unknown,mark:Mark):Promise<Receipt>{
  const record:Observation={format:"fabric1.installation.v1",...mark,
    candidate:"fcd_"+await fingerprint(manifest),sections:compareDeclaration(value),
    external_action_authorized:false};
  return {...record,reference:"fci_"+await fingerprint(record)};
}

function isMark(value:unknown):value is Gate{
  return typeof value==="string"&&["matched","different","unavailable","unchecked"].includes(value);
}
function validateShape(value:unknown,now:number):asserts value is Receipt{
  requireThat(isRecord(value)&&value.format==="fabric1.installation.v1"&&
    typeof value.source==="string"&&["public","file","baseline","candidate"].includes(value.source)&&
    value.external_action_authorized===false&&isMark(value.accounts)&&isMark(value.service));
  requireThat(value.source==="public"||value.accounts==="unchecked"&&value.service==="unchecked");
  requireThat(Number.isSafeInteger(value.at)&&Number(value.at)>0&&Number(value.at)<=now+60_000,
    "Check the time of this report. Future observations cannot be used.");
  requireThat(Array.isArray(value.sections)&&value.sections.length===keys.length);
  for(const [i,row] of value.sections.entries()){
    const key=keys[i],allowed=names[key];
    requireThat(isRecord(row)&&row.key===key&&Array.isArray(row.missing)&&Array.isArray(row.changed)&&
      typeof row.reordered==="boolean"&&Number.isSafeInteger(row.extra)&&Number.isSafeInteger(row.repeated));
    const lists=[...row.missing,...row.changed];
    requireThat(lists.length<=allowed.length&&new Set(lists).size===lists.length&&lists.every(v=>allowed.includes(v)));
    const sorted=(v:string[])=>v.every((t,i)=>i===0||allowed.indexOf(v[i-1])<allowed.indexOf(t));
    requireThat(sorted(row.missing)&&sorted(row.changed)&&Number(row.extra)>=0&&Number(row.repeated)>=0&&
      allowed.length-row.missing.length+Number(row.extra)+Number(row.repeated)<=4096);
    requireThat(!row.reordered||!row.extra&&!row.repeated&&!row.missing.length);
    if(key==="product")requireThat(!row.missing.length&&!row.extra&&!row.repeated&&!row.reordered);
    requireThat(Object.keys(row).sort().join(",")==="changed,extra,key,missing,reordered,repeated");
  }
  requireThat(Object.keys(value).sort().join(",")==="accounts,at,candidate,external_action_authorized,format,reference,sections,service,source");
}

// A reference detects changes to known fields. It cannot authenticate who
// made an observation. A CLI wrapper and all unknown provider data are dropped.
export async function readDeclaration(input:unknown,now:number):Promise<Receipt>{
  const value=isRecord(input)&&Object.hasOwn(input,"installation")?input.installation:input;
  if(isRecord(value)&&value.format==="fabric1.installation.v1"){
    validateShape(value,now);
    const {reference,...report}=value;
    requireThat(value.candidate==="fcd_"+await fingerprint(manifest),"This report compares a different release. Run the public check again.");
    requireThat(reference==="fci_"+await fingerprint(report),"The installation report has changed. Recreate it from the original source.");
    return value;
  }
  return observe(value,{at:now,source:"file",accounts:"unchecked",service:"unchecked"});
}

export async function readDiscovery(input:unknown,book:AssignmentBook,now:number):Promise<Inventory>{
  const found=inventory(book,input,await fingerprint(book));
  requireThat(found&&found.source!=="Manifest"&&found.checkedAt>0&&found.checkedAt<=now+60_000,
    "Use a current Fabric1 or Admetos catalog check from this kit. A manifest alone cannot establish visible tools.");
  return found;
}
