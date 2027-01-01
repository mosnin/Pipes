#!/usr/bin/env node
// Generate a Lean source file locally. No network, eval of model data or
// automatic proof execution. Only numeric ledger fields reach the renderer.
import {readFileSync, statSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {createJiti} from "jiti";

const root=fileURLToPath(new URL("../src",import.meta.url));
const load=createJiti(import.meta.url,{alias:{"@":root}});
const {render,ledger}=load("../src/domain/studio/allowance/proof");

function read(path,max){
  const s=statSync(path);
  if(!s.isFile()||s.size>max)throw Error("Expected a regular file within the size limit.");
  const bytes=readFileSync(path);
  if(bytes.length>max)throw Error("File grew beyond its size limit.");
  return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
}
async function main(){
  const args=process.argv.slice(2);
  const model=args[0]==="--system";
  const [file,pin,...extras]=args.slice(model?2:0);
  if(!file||extras.length||(pin!==undefined&&!/^[a-f0-9]{64}$/.test(pin)))
    throw Error("Usage: node scripts/check-allowance.mjs [--system book.json] file.json [source_sha256]");
  const raw=read(file,1024*1024);
  let data;
  if(model){
    const {assemble}=load("../src/domain/studio/assemble");
    const {verify}=load("../src/domain/studio/allowance/record");
    const source=assemble(JSON.parse(read(args[1],2*1024*1024)));
    data=ledger(await verify(source,raw));
  }else{
    data=JSON.parse(raw);
    if(data?.format!=="fabric1.allowance.bound.v1")throw Error("Use the numeric ledger or supply --system with the report.");
  }
  const text=render(data);
  const checksum=createHash("sha256").update(text).digest("hex");
  if(pin&&pin!==checksum)throw Error("The proof source hash differs.");
  console.error(JSON.stringify({system_replayed:model,source_sha256:checksum,lean_executed:false}));
  process.stdout.write(text);
}
main().catch(e=>{
  // Do not echo model fragments, labels or paths into logs.
  console.error(e instanceof Error && /^(Usage:|Use the numeric ledger|The proof source hash)/.test(e.message)
    ? e.message : "Could not reconstruct the allowance proof. Check the file, revision, declarations and boundary.");
  process.exitCode=1;
});
