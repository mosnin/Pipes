// This runs only inside the disposable local browser suite. Input is an
// ephemeral credential on a private pipe. Never log input, network errors,
// server responses, the child's environment or the workspace session.
import {readFileSync} from "node:fs";
import {unzipSync,strFromU8} from "fflate";
import {client} from "../../integrations/fabric1/client.mjs";

try{
  const {baseURL,secret,assignment}=JSON.parse(readFileSync(0,"utf8"));
  if(process.env.FABRIC1_DISPOSABLE!=="1"||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL))throw Error();
  const response=await fetch(baseURL+"/api/skills?kit=agent",{redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error();
  const kit=unzipSync(new Uint8Array(await response.arrayBuffer()));
  for(const file of ["client.mjs","assignment.mjs"]){
    if(!readFileSync("integrations/fabric1/"+file).equals(kit["fabric1/"+file]))throw Error();
  }
  const catalog=JSON.parse(strFromU8(kit["fabric1/catalog.json"]));
  const direct="https://fabric1.si/api/mcp";
  const api=client(catalog,{FABRIC_MCP_URL:direct,FABRIC_TOKEN:secret},(url,init)=>{
    if(url.href!==direct||JSON.parse(init.body).method!=="tools/list")throw Error();
    return fetch(baseURL+"/api/mcp",init);
  },assignment);
  const report=await api.verify();
  const blocked=await api.call("launch_project",{}).then(()=>false,e=>e.message==="outside_profile");
  if(!blocked)throw Error();
  process.stdout.write(JSON.stringify(report));
}catch{process.exitCode=2;}
