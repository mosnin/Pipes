// @vitest-environment node
import {afterEach, describe, expect, it, vi} from "vitest";
import {ConvexHttpClient} from "convex/browser";
import {createRecovery} from "@/lib/convex/recovery";
import {getConvexHttpClient} from "@/lib/convex/httpClient";
import {api} from "../../convex/_generated/api";

const timeout = "[Request ID: 0123456789abcdef] Server Error\nFunction execution timed out (maximum duration: 1s)";
const url = "https://example.convex.cloud";
const stop = () => Promise.resolve();
const failed = (extra:object={},status=560) => Response.json({status:"error",errorMessage:timeout,...extra},{status});
const okay = () => Response.json({status:"success",value:{ok:true}});
const request = (operation="get",signal?:AbortSignal) => ({
  method:"POST",signal,
  body:JSON.stringify({path:"documents:"+operation, format:"convex_encoded_json",args:[{test:"sample"}]})
});
afterEach(()=>vi.unstubAllGlobals());

describe("document transport under overload",()=>{
  it("uses the SDK's actual wire format and submits the identical command exactly once more",async()=>{
    const runtime=createRecovery(stop);
    const submit=vi.fn().mockImplementationOnce(()=>failed({},200)).mockImplementationOnce(okay)
      .mockImplementationOnce(()=>failed()).mockImplementationOnce(okay);
    vi.stubGlobal("fetch",submit);
    const client=new ConvexHttpClient(url,{fetch:runtime.transport});
    await expect(client.query(api.documents.get,{kind:"test",id:"field",serverKey:"fixture"})).resolves.toEqual({ok:true});
    await expect(client.mutation(api.documents.applyProject,{items:[],serverKey:"fixture"})).resolves.toEqual({ok:true});
    expect(submit).toHaveBeenCalledTimes(4);
    expect(submit.mock.calls[0]).toEqual(submit.mock.calls[1]);
    expect(submit.mock.calls[2]).toEqual(submit.mock.calls[3]);
    expect(runtime.report()).toMatchObject({
      read:{timeouts:1,attempts:1,responses:1},
      write:{timeouts:1,attempts:1,responses:1},available:2
    });
    expect(JSON.stringify(runtime.report())).not.toMatch(/fixture|field|documents|example|Request ID/);
  });
  it("allows only a read retry for compact group status and never repeats a blind put",async()=>{
    const {transport,report}=createRecovery(stop);
    const send=vi.fn().mockImplementationOnce(()=>failed()).mockImplementationOnce(okay).mockImplementation(()=>failed());
    vi.stubGlobal("fetch",send);
    expect((await transport(url+"/api/query",request("screenStatus"))).status).toBe(200);
    expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
    expect((await transport(url+"/api/mutation",request("screenStatus"))).status).toBe(560);
    expect((await transport(url+"/api/mutation",request("put"))).status).toBe(560);
    expect(send).toHaveBeenCalledTimes(4);
    expect(report()).toMatchObject({read:{attempts:1,responses:1},write:{attempts:0,timeouts:0}});
  });
  it("propagates an unknown outcome once and never attempts a third write",async()=>{
    const {transport,report}=createRecovery(stop);
    const lost=new Error("Connection lost");
    const send=vi.fn().mockRejectedValueOnce(lost).mockImplementationOnce(()=>failed())
      .mockRejectedValueOnce(lost).mockImplementation(()=>failed());
    vi.stubGlobal("fetch",send);
    const attempt=()=>transport(url+"/api/mutation",request("commit"));
    await expect(attempt()).rejects.toBe(lost);
    expect(send).toHaveBeenCalledTimes(1);
    await expect(attempt()).rejects.toBe(lost);
    expect(send).toHaveBeenCalledTimes(3);
    expect((await attempt()).status).toBe(560);
    expect(send).toHaveBeenCalledTimes(5);
    expect(report().write).toMatchObject({attempts:2,responses:0,unavailable:2});
  });
  it("refuses application messages, status lookalikes, invalid JSON, unrelated mutations and malformed envelopes",async()=>{
    const {transport,report}=createRecovery(stop);
    const send=vi.fn();
    vi.stubGlobal("fetch",send);
    const samples=[
      failed({errorMessage:"Uncaught Error: "+timeout}),failed({errorMessage:timeout+"\nDetails"}),
      failed({errorData:"internal"}),failed({value:0}),failed({status:"ok"}),
      failed({errorMessage:"Server Error"}),failed({errorMessage:"Function execution timed out (maximum duration: 1s)"}),
      failed({},503),failed({},429),failed({},401),failed({errorMessage:"[Request ID: 0123456789abcdef] Server Error"},200),
      failed({errorData:0},200),failed({value:{}},200),failed({errorMessage:timeout+"\nsecret"},200),
      failed({logLines:["x".repeat(8000)]}),
      new Response("{}",{status:560}),new Response("{",{status:560,headers:{"content-type":"application/json"}})
    ];
    for(const response of samples){
      send.mockResolvedValueOnce(response);
      const original=await transport(url+"/api/mutation",request("commit"));
      expect(original).toBe(response);
      expect((await original.text()).length).toBeGreaterThan(0);
    }
    send.mockImplementation(()=>failed());
    for(const op of ["applyProject","get","put","metrics","remove","limited","acceptInvite"]){
      const endpoint=op==="applyProject"?"query":"mutation";
      const out=await transport(url+"/api/"+endpoint,request(op));
      expect(out.status).toBe(560);
    }
    expect(send).toHaveBeenCalledTimes(samples.length+7);
    expect(report().write.timeouts+report().read.timeouts).toBe(0);
  });
  it("reserves credits before backoff, bounds the fleet burst and replenishes only from first responses",async()=>{
    const {transport,report}=createRecovery(stop);
    const send=vi.fn().mockImplementation(()=>failed());
    vi.stubGlobal("fetch",send);
    const call=()=>transport(url+"/api/query",request("recent"));
    const answers=await Promise.all(Array.from({length:128},call));
    expect(answers.every(a=>a.status===560)).toBe(true);
    expect(send).toHaveBeenCalledTimes(132);
    expect(report()).toMatchObject({available:0,ceiling:4,read:{timeouts:128,attempts:4,unavailable:4,limited:124}});
    send.mockImplementation(okay);
    for(let i=0;i<9;i++)await call();
    expect(report().available).toBe(0);
    await call();
    expect(report().available).toBe(1);
    send.mockImplementationOnce(()=>failed());
    expect((await call()).status).toBe(200);
    expect(report().available).toBe(0);
    const copy=report();
    copy.read.attempts=-1;
    expect(report().read.attempts).toBe(5);
  });
  it("does not treat HTTP 200 as a successful function and bounds body inspection", async()=>{
    const {transport,report}=createRecovery(stop);
    const send=vi.fn().mockImplementation(()=>failed({},200));
    vi.stubGlobal("fetch",send);
    const attempt=()=>transport(url+"/api/mutation",request("commit"));
    for(let i=0;i<4;i++)expect(await (await attempt()).json()).toEqual({status:"error",errorMessage:timeout});
    expect(send).toHaveBeenCalledTimes(8);
    expect(report()).toMatchObject({available:0,write:{timeouts:4,attempts:4,responses:0,unavailable:4}});
    const large = "w".repeat(8000);
    const fresh = [
      ()=>failed({errorMessage:"[Request ID: 12345678] Server Error"},200),
      ()=>Response.json({status:"success",value:large}),
      ()=>failed({status:"success",value:0},200),
      ()=>Response.json({status:"success",value:large},{headers:{"content-length":"8200"}}),
      ()=>Response.json({status:"success"})
    ];
    for(const make of [...fresh,...fresh]){
      send.mockImplementationOnce(make);
      expect(await (await attempt()).json()).toEqual(await make().json());
    }
    expect(report().available).toBe(0);
    expect(send).toHaveBeenCalledTimes(18);
  });
  it("cancels during backoff without transmitting again",async()=>{
    const a=new AbortController();
    const {transport,report}=createRecovery(async()=>a.abort());
    const send=vi.fn().mockImplementation(()=>failed());
    vi.stubGlobal("fetch",send);
    const result=await transport(url+"/api/mutation",request("commit",a.signal));
    expect(result.status).toBe(560);
    expect(send).toHaveBeenCalledTimes(1);
    expect(report()).toMatchObject({available:4,write:{timeouts:1,cancelled:1,attempts:0}});
  });
  it("keeps unknown server details private on the production client",async()=>{
    const secret="fabric1-local-test-value-".repeat(2);
    const send=vi.fn().mockImplementationOnce(()=>failed())
      .mockImplementationOnce(()=>failed({errorMessage:"[Request ID: 0] Server Error\nValidationError: "+secret+" private"}));
    vi.stubGlobal("fetch",send);
    const client=getConvexHttpClient({CONVEX_URL:url,PIPES_CONVEX_SERVER_KEY:secret});
    await expect(client.query(api.documents.get,{kind:"demo",id:"sample"})).rejects.toThrow("Something went wrong on the server.");
    expect(send).toHaveBeenCalledTimes(2);
  });
});
