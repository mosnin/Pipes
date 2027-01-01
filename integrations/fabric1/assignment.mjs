// Both the browser and the portable Node client compile the same public assignment.
// No endpoint, token, prompt, argument or customer identifier belongs here.
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const unique = values => [...new Set(values)].sort();
export const limits = {skills:8, tools:24};

// Ignore key order, never drop a schema field named "description", "title",
// "__proto__" or "constructor". Unknown keywords also participate in the check.
export function canonical(value, depth=0) {
  if(depth>48) throw new Error("check_depth");
  if(Array.isArray(value))return "["+value.map(v=>canonical(v,depth+1)).join(",")+"]";
  if(object(value)){
    const fields=Object.keys(value).filter(k=>value[k]!==undefined).sort();
    return "{"+fields.map(k=>JSON.stringify(k)+":"+canonical(value[k],depth+1)).join(",")+"}";
  }
  if(value===null||typeof value==="boolean"||typeof value==="string"||Number.isFinite(value))
    return JSON.stringify(value);
  throw new Error("check_value");
}


// Normalize only set-valued JSON Schema keywords, within schemas. Keys in
// properties maps are names. Arrays in examples, defaults and const can be data.
function schemaOrder(value,depth=0){
  if(!object(value))return value;
  if(depth>48)throw new Error("check_depth");
  const out={...value};
  const next=entry=>schemaOrder(entry,depth+1);
  for(const key of ["required","enum"]){
    const items=value[key];
    if(Array.isArray(items)&&items.every(t=>typeof t==="string"))out[key]=[...items].sort();
  }
  for(const key of ["properties","patternProperties","$defs","definitions","dependentSchemas"]){
    const map=value[key];
    if(object(map))out[key]=Object.fromEntries(Object.entries(map).map(([name,item])=>[name,next(item)]));
  }
  for(const key of ["items","oneOf","anyOf","allOf","prefixItems","contains","propertyNames",
    "additionalProperties","additionalItems","not","if","then","else","unevaluatedItems","unevaluatedProperties"]){
    if(Object.hasOwn(value,key))out[key]=Array.isArray(value[key])?value[key].map(next):next(value[key]);
  }
  return out;
}

export function contract(tool) {
  if(!object(tool)||!object(tool.inputSchema)||tool.inputSchema.type!=="object"||
    (tool.annotations!==undefined&&!object(tool.annotations)))throw new Error("check_contract");
  // Include nested descriptions because some schemas deliberately use open records.
  // Top-level prose and transport-specific tool names are not part of the input.
  return canonical({inputSchema:schemaOrder(tool.inputSchema),annotations:tool.annotations??{}});
}

export function assignment(book, request) {
  if(!object(request)||Object.keys(request).some(k=>k!=="mode"&&k!=="skills")||
    !["read","task"].includes(request.mode)||!Array.isArray(request.skills)||
    !request.skills.length||request.skills.length>limits.skills||
    !request.skills.every(k=>typeof k==="string"&&Object.hasOwn(book.skills,k))||
    new Set(request.skills).size!==request.skills.length)
    return {error:"check_skills_and_mode"};
  const mode=request.mode;
  const skills=unique(request.skills);
  const included=[];
  const omitted=[];
  const empty=[];
  for(const key of skills){
    const skill=book.skills[key];
    let count=0;
    for(const name of skill.tools){
      if(!Object.hasOwn(book.tools,name))return {error:"check_catalog"};
      if(mode==="read"&&book.tools[name].effect!=="read")omitted.push(name);
      else {included.push(name);count++;}
    }
    if(!count)empty.push(key);
  }
  if(empty.length)return {error:"no_read_step",skills:empty};
  const tools=unique(included);
  if(tools.length>limits.tools)return {error:"split_assignment"};
  const needs=unique(tools.flatMap(k=>book.tools[k].needs));
  // systems:write implies standard capabilities. Never introduce it as a shortcut.
  const capabilities=needs.includes("systems:write")?needs.filter(k=>["systems:write","memory:private","connections:secrets"].includes(k)):needs;
  const descriptors=tools.map(name=>book.tools[name]);
  return {
    format:"fabric1.assignment.v1",mode,skills,capabilities,mcpTools:tools,
    omitted:unique(omitted),changes:tools.filter(name=>book.tools[name].effect!=="read"),
    procedures:skills.map(k=>book.skills[k].proof),
    contracts:descriptors.map(t=>t.proof),
    descriptorBytes:1+descriptors.reduce((n,t)=>n+t.bytes+1,0)
  };
}

export function review(book, saved) {
  if(!object(saved)||saved.format!=="fabric1.assignment.v1")return;
  const rebuilt=assignment(book,{mode:saved.mode,skills:saved.skills});
  if(!rebuilt.error&&canonical(rebuilt)===canonical(saved))return rebuilt;
}

// Inspect only counters, fixed labels and tool names bound to this plan. An
// imported finding is an unsigned observation, never a grant or a decision.
export function finding(plan,saved,id) {
  if(!object(saved)||saved.format!=="fabric1.assignment-check.v1"||
      !/^[0-9a-f]{64}$/.test(id)||saved.assignment!==id)return;
  const {connection,status,scope,required,matched,missing,changed,extra,requests,resultBytes,checkedAt}=saved;
  const direct=connection==="Fabric1"&&scope==="direct_listing";
  if(Object.keys(saved).some(k=>!["format","connection","status","scope","required","matched","missing",
    "changed","extra","requests","resultBytes","assignment","checkedAt"].includes(k)))return;
  if(!direct&&(connection!=="Admetos"||scope!=="client_filter"||extra!==undefined))return;
  const integer=n=>Number.isSafeInteger(n)&&n>=0;
  if(direct&&!integer(extra)||!integer(requests)||requests<1||requests>(direct?12:limits.tools)||
    !integer(resultBytes)||!integer(matched)||required!==plan.mcpTools.length||
    !integer(checkedAt)||checkedAt>8640000000000000||(!direct&&requests!==required))return;
  if(!Array.isArray(missing)||!Array.isArray(changed))return;
  const issues=[...missing,...changed];
  if(issues.length+matched!==required||new Set(issues).size!==issues.length||
      !issues.every(t=>plan.mcpTools.includes(t))||
      status!==(issues.length||extra?"blocked":"matched"))return;
  return {connection,status,required,matched,missing,changed,extra,requests,resultBytes,checkedAt};
}

// Compare one observed inventory with this local kit. Reports contain only
// known names and aggregated counts. Unknown products and prose stay local.
export function coverage(book,source,observed,kit,checkedAt) {
  if(!["Manifest","Fabric1","Admetos"].includes(source)||!Number.isSafeInteger(checkedAt)||
      checkedAt<0||checkedAt>8640000000000000||!/^[0-9a-f]{64}$/.test(kit))return;
  const missing=[],changed=[];
  const names=Object.keys(book.tools).sort();
  for(const name of names){
    const tool=book.tools[name];
    if(!observed.has(name))missing.push(name);
    else if(observed.get(name)!==(source==="Manifest"?tool.effect:tool.proof))changed.push(name);
  }
  const matches=names.filter(k=>!missing.includes(k)&&!changed.includes(k));
  const skills=Object.keys(book.skills);
  const covered=mode=>skills.filter(skill=>{
    const plan=assignment(book,{mode,skills:[skill]});
    return !plan.error&&plan.mcpTools.every(t=>matches.includes(t));
  }).length;
  return {format:"fabric1.catalog-check.v1",source,kit,checkedAt,required:names.length,matched:matches.length,
    missing,changed,skills:skills.length,read:covered("read"),task:covered("task")};
}

export function declarations(book,manifest,kit,checkedAt) {
  if(manifest?.id!=="pipes"||manifest.mcp?.url!=="https://fabric1.si/api/mcp"||
    !Array.isArray(manifest.mcp.tools)||manifest.mcp.tools.length>4096)return;
  const seen=new Map();
  for(const tool of manifest.mcp.tools){
    if(typeof tool?.name!=="string"||typeof tool.effect!=="string"||seen.has(tool.name))return;
    seen.set(tool.name,tool.effect);
  }
  return coverage(book,"Manifest",seen,kit,checkedAt);
}

export function inventory(book,saved,kit) {
  if(!object(saved)||saved.format!=="fabric1.catalog-check.v1"||saved.kit!==kit||
    !Array.isArray(saved.missing)||!Array.isArray(saved.changed))return;
  const expected=new Map();
  for(const [name,tool] of Object.entries(book.tools)){
    if(!saved.missing.includes(name))expected.set(name,saved.changed.includes(name)?"":
      saved.source==="Manifest"?tool.effect:tool.proof);
  }
  const result=coverage(book,saved.source,expected,kit,saved.checkedAt);
  if(result&&canonical(result)===canonical(saved))return result;
}
