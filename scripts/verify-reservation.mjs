// Rebuild numeric evidence from a trusted local Fabric1 installation.
// No evaluation of user-supplied code, shell invocation or remote fetch.
import {createJiti} from "jiti";
import {createHash} from "node:crypto";
import {open,mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {parseArgs} from "node:util";
import {fileURLToPath} from "node:url";

const root=fileURLToPath(new URL("../src/",import.meta.url));
const load=createJiti(import.meta.url,{alias:{"@":root}});
const {readBook,BOUNDS}=load("@/domain/studio/format");
const {assemble}=load("@/domain/studio/assemble");
const {certificate,printCertificate}=load("@/domain/studio/reservation/review");
const {reservationProof}=load("@/domain/studio/reservation/proof");
const hash=data=>createHash("sha256").update(data).digest("hex");

async function read(path,limit){
  const f=await open(path,"r");
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>limit)throw Error("Check the file type or size");
    const data=Buffer.alloc(limit+1);
    let n=0;
    while(n<=limit){
      const {bytesRead}=await f.read(data,n,data.length-n,n);
      if(!bytesRead)break;
      n+=bytesRead;
    }
    if(n>limit)throw Error("File is too large");
    return data.subarray(0,n);
  }finally{await f.close();}
}

const string={type:"string"};
async function main(){
  const {values:v}=parseArgs({options:{book:string,example:string,pool:string,amount:string,expected:string,
    write:string,json:string,lean:string,help:{type:"boolean"}}});
  if(v.help){
    console.log("node scripts/verify-reservation.mjs (--example ID | --book system.json) --pool ID [--amount N] [--expected fcap_...] [--write NEW_DIR] [--json RECEIPT] [--lean PROOF]");
    return;
  }
  if(!!v.example===!!v.book||!v.pool)throw Error("Choose one source and one pool");
  if(v.amount!==undefined&&!/^(0|[1-9][0-9]{0,9})$/.test(v.amount))throw Error("Use whole nonnegative units");
  let book;
  if(v.book)book=readBook(JSON.parse((await read(v.book,BOUNDS.bytes)).toString("utf8")));
  else{
    const {example,EXAMPLES}=load("@/domain/studio/examples");
    if(!EXAMPLES.some(e=>e.id===v.example))throw Error("Unknown example");
    book=example(v.example);
  }
  const receipt=await certificate(assemble(book),v.pool,v.amount===undefined?undefined:Number(v.amount));
  if(v.expected!==undefined&&v.expected!==receipt.expected)throw Error("Receipt changed");
  const json=printCertificate(receipt);
  const lean=reservationProof(receipt);
  // Always compare bytes against locally generated files. Never import or
  // compile the submitted proof. Use a fresh directory for local exports.
  if(v.json&&!(await read(v.json,131072)).equals(Buffer.from(json)))throw Error("Receipt mismatch");
  if(v.lean&&!(await read(v.lean,262144)).equals(Buffer.from(lean)))throw Error("Proof mismatch");
  if(v.write!==undefined){
    if(!v.write.trim())throw Error("Choose a new output directory");
    const out=resolve(v.write);
    await mkdir(out,{mode:0o700});
    const flags={flag:"wx",mode:0o600};
    await writeFile(resolve(out,"receipt.json"),json,flags);
    await writeFile(resolve(out,"Reservation.lean"),lean,flags);
  }
  const x=receipt.experiment;
  console.log(JSON.stringify({source:receipt.source,expected:receipt.expected,file_sha256:hash(json),
    lean_sha256:hash(lean),amount:x.amount,minimum:x.minimum,previous:x.previous,peak:x.peak,replay:x.replay,
    matched:[...(v.json?["json"]:[]),...(v.lean?["lean"]:[])],lean_checked_here:false}));
}

main().catch(()=>{
  console.error("Unable to reproduce the capacity review. Check the source, pool, amount, receipt and file paths. Use --help for options.");
  process.exitCode=1;
});
