// @vitest-environment node
import {afterEach,expect,it,vi} from "vitest";
import {readGrants} from "@/components/settings/grant-list";

afterEach(()=>vi.useRealTimers());

it.each([0,408,500,502,503,504])("recovers a transient %i with one no-store GET",async status=>{
  vi.useFakeTimers();
  const c=new AbortController();
  const transport=vi.fn<typeof fetch>();
  if(status)transport.mockResolvedValueOnce(new Response("temporary",{status}));
  else transport.mockRejectedValueOnce(new TypeError("offline"));
  transport.mockResolvedValueOnce(new Response("ok"));
  const pending=readGrants(c.signal,transport);
  await vi.runAllTimersAsync();
  const reply=await pending;
  expect(reply?.ok).toBe(true);
  expect(transport).toHaveBeenCalledTimes(2);
  for(const [url,request] of transport.mock.calls){
    expect(url).toBe("/api/settings/tokens");
    expect(request).toMatchObject({method:"GET",cache:"no-store",redirect:"error"});
    expect(request?.signal).toBe(c.signal);
    expect(request?.body).toBeUndefined();
  }
});

it.each([200,400,401,403,404,409,429])("does not replay successful or refused reads on %i",async status=>{
  const transport=vi.fn<typeof fetch>().mockResolvedValue(new Response("",{status}));
  const r=await readGrants(new AbortController().signal,transport);
  expect(r?.status).toBe(status);
  expect(transport).toHaveBeenCalledTimes(1);
});

it("stops on persistent errors and does not revive superseded reads",async()=>{
  vi.useFakeTimers();
  const c=new AbortController();
  const transport=vi.fn<typeof fetch>().mockRejectedValue(Error("unavailable"));
  const pending=readGrants(c.signal,transport);
  await vi.runAllTimersAsync();
  expect(await pending).toBeUndefined();
  expect(transport).toHaveBeenCalledTimes(2);
  const next=readGrants(c.signal,transport);
  c.abort();
  await vi.runAllTimersAsync();
  expect(await next).toBeUndefined();
  expect(await readGrants(c.signal,transport)).toBeUndefined();
  expect(transport).toHaveBeenCalledTimes(3);
});
