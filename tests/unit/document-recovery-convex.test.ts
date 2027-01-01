// @vitest-environment node
import {expect,it,vi} from "vitest";
import {getConvexHttpClient} from "@/lib/convex/httpClient";
import {api} from "../../convex/_generated/api";

// Transport fault injection, with real writes and revision checks on a disposable
// server. Never issue a test command to a linked or production installation.
it.skipIf(process.env.FABRIC1_LOAD!=="local")("preserves revision fences across a competing commit and a lost response",async()=>{
  if (process.env.CONVEX_URL!=="http://127.0.0.1:3210"||!process.env.PIPES_CONVEX_SERVER_KEY)
    throw new Error("This test requires a disposable loopback server.");
  const client = getConvexHttpClient();
  const doc={kind:"test-recovery",id:crypto.randomUUID()};
  const workspaceId="test-"+crypto.randomUUID();
  const save=(expectedRev:number,source:string,writer=client) => writer.mutation(api.documents.commit,{
    put:{...doc,workspaceId,expectedRev,data:{rev:expectedRev+1,source}}
  });
  const value=()=>client.query(api.documents.get,doc);
  const network=globalThis.fetch;
  let phase:"open"|"compete"|"lost"="open", calls=0;
  let racing=false;
  const attempts:string[]=[];
  try {
    vi.stubGlobal("fetch",async (input:RequestInfo|URL,init?:RequestInit)=>{
      if(input!=="http://127.0.0.1:3210/api/mutation"||racing)return network(input,init);
      calls++;
      // Keep no request data in diagnostics or assertion messages.
      if(phase==="lost"){
        const response=await network(input,init);
        await response.arrayBuffer();
        throw new TypeError("Response lost in transit");
      }
      if(calls!==1)return network(input,init);
      if(phase==="compete"){
        racing=true;
        try { attempts.push((await save(0,"other",getConvexHttpClient())).ok?"won":"lost"); }
        finally { racing=false; }
      }
      return Response.json({status:"error",errorMessage:"[Request ID: 123456789abcdef0] Server Error\nFunction execution timed out (maximum duration: 1s)"});
    });
    expect((await save(-1,"first")).ok).toBe(true);
    expect(calls).toBe(2);
    expect(await value()).toMatchObject({data:{rev:0,source:"first"}});
    phase="compete";calls=0;
    expect(await save(0,"late")).toMatchObject({ok:false,currentRev:1});
    expect(calls).toBe(2);
    expect(attempts).toEqual(["won"]);
    expect(await value()).toMatchObject({data:{rev:1,source:"other"}});
    phase="lost";calls=0;
    await expect(save(1,"once")).rejects.toThrow("Response lost in transit");
    expect(calls).toBe(1);
    expect(await value()).toMatchObject({data:{rev:2,source:"once"}});
  } finally {
    vi.unstubAllGlobals();
    await client.mutation(api.documents.remove,doc);
  }
},45000);
