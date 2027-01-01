#!/usr/bin/env node
// Generate a known program from numeric data. Never run a submitted Lean file.
import {createJiti} from "jiti";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {readFileSync,writeFileSync,mkdtempSync,statSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const root=fileURLToPath(new URL("../src",import.meta.url));
const j=createJiti(import.meta.url,{alias:{"@":root}});
const {render,jointProof}=j("../src/domain/studio/scale/lean");
const {reopen}=j("../src/domain/studio/scale/receipt");

async function main(){
  const [file,pin,...extra]=process.argv.slice(2);
  if(!file||extra.length||pin!==undefined&&!/^[a-f0-9]{64}$/.test(pin))
    throw Error("Usage: node scripts/check-joint.mjs file.json [source_sha256]");
  const stat=statSync(file);
  if(!stat.isFile()||stat.size>3*1024*1024)throw Error("Use a JSON file up to 3 MiB.");
  const bytes=readFileSync(file);
  if(bytes.length!==stat.size)throw Error("Choose an unchanged file.");
  const data=bytes.toString("utf8");
  let raw;
  try{raw=JSON.parse(data);}catch{throw Error("Expected JSON.");}
  let proof,study,source;
  const simulation=raw?.format==="fabric1.scale.v1";
  if(simulation){
    const {report}=await reopen(data);
    proof=jointProof(report);
    study=report.expected;
    source=report.source;
  }else{
    if(raw?.format!=="fabric1.joint-proof.v1"||!raw.ledger||raw.expected!==raw.ledger.expected||
        raw.source!==raw.ledger.source||raw.external_action_authorized!==false)
      throw Error("Expected a joint capacity export or a matching structured ledger response.");
    if(!pin)throw Error("Use the proof manifest digest to check a numeric ledger.");
    proof=render(raw.ledger);
    study=raw.expected;
    source=raw.source;
  }
  const hash=createHash("sha256").update(proof).digest("hex");
  if(pin&&pin!==hash||!simulation&&hash!==raw.source_sha256)throw Error("The proof source differs from its expected digest.");
  const dir=mkdtempSync(join(tmpdir(),"fabric1-joint-"));
  try{
    const path=join(dir,"JointCapacity.lean");
    writeFileSync(path,proof,{encoding:"utf8",flag:"wx",mode:0o600});
    const check=spawnSync(process.env.LEAN||"lean",["-DwarningAsError=true",path],
      {encoding:"utf8",timeout:90000,maxBuffer:256*1024});
    if(check.error?.code==="ENOENT")throw Error("Install Lean 4 or set LEAN to its executable.");
    if(check.status!==0)throw Error("Lean did not accept this proof. Check the inputs and Lean version.");
    console.log(JSON.stringify({verified:true,study,source,source_sha256:hash,
      claim:proof.includes("theorem optimal ")?"least_cost_maximum":"coverage",
      replayed_simulations:simulation,external_action_authorized:false}));
  }finally{
    rmSync(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{
  console.error(e instanceof Error?e.message.slice(0,240):"Check failed.");
  process.exitCode=1;
});
