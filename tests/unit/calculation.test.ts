import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {calculation,ready,type Computation} from "@/components/studio/calculation";

type Job={sequence:number};
type Termination=ReturnType<typeof vi.fn>;
type Stub={
  onmessage:((e:MessageEvent)=>void)|null;
  onmessageerror:((e:MessageEvent)=>void)|null;
  onerror:((e:ErrorEvent)=>void)|null;
  terminate:Termination;
  postMessage:Termination;
};
const message=(data:unknown)=>({data} as MessageEvent);
const failed=()=>({preventDefault:vi.fn()} as unknown as ErrorEvent);
const send=(w:Stub,value:unknown)=>w.onmessage?.(message(value));
function harness(){
  const workers:Stub[]=[];
  const create=vi.fn(()=>{
    const next:Stub={onmessage:null,onerror:null,onmessageerror:null,postMessage:vi.fn(),terminate:vi.fn()};
    workers.push(next);
    return next as unknown as Worker;
  });
  const c:Computation<Job>=calculation(create);
  const error=vi.fn(),reply=vi.fn();
  c.onerror=error;
  c.onmessage=e=>reply(e.data);
  const payload={revision:"v7",source:new Uint8Array(17)};
  return {c,workers,create,payload,error,reply};
}
beforeEach(()=>{vi.useFakeTimers();});
afterEach(()=>{vi.clearAllTimers();vi.useRealTimers();});

it("keeps the input private until ready and permits later queries on the same worker",()=>{
  const {workers,c,payload,error,reply}=harness();
  c.start(payload);
  const w=workers[0];
  expect(w.postMessage).not.toHaveBeenCalled();
  expect(()=>c.postMessage({point:1})).toThrow("initial");
  send(w,ready);
  expect(w.postMessage).toHaveBeenCalledExactlyOnceWith(payload);
  expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(60000);
  send(w,{sequence:1});c.postMessage({point:1});send(w,{sequence:2});
  expect(w.postMessage.mock.calls).toEqual([[payload],[{point:1}]]);
  expect(reply.mock.calls).toEqual([[{sequence:1}],[{sequence:2}]]);
  expect(error).not.toHaveBeenCalled();
  expect(()=>c.start(payload)).toThrow("new calculation");
  c.terminate();c.terminate();
  expect(w.terminate).toHaveBeenCalledTimes(1);
});

it.each(["silent","load","constructor"] as const)("recovers from a %s start and never accepts obsolete messages",kind=>{
  const {workers,create,c,payload,error,reply}=harness();
  if(kind==="constructor")create.mockImplementationOnce(()=>{throw Error("local detail");});
  c.start(payload);
  const old=workers.at(-1),late=old?.onmessage,lateError=old?.onerror;
  if(kind==="silent")vi.advanceTimersByTime(8000);
  if(kind==="load")old?.onerror?.(failed());
  vi.advanceTimersByTime(399);
  expect(create).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(create).toHaveBeenCalledTimes(2);
  const next=workers.at(-1)!;
  if(old){
    expect(old.terminate).toHaveBeenCalledTimes(1);
    expect(old.postMessage).not.toHaveBeenCalled();
    late?.(message(ready));lateError?.(failed());late?.(message({sequence:0}));
  }
  expect(reply).not.toHaveBeenCalled();
  expect(next.postMessage).not.toHaveBeenCalled();
  send(next,ready);
  expect(next.postMessage).toHaveBeenCalledExactlyOnceWith(payload);
  send(next,{sequence:12});
  expect(reply).toHaveBeenCalledExactlyOnceWith({sequence:12});
  expect(error).not.toHaveBeenCalled();
  c.terminate();
});

it("bounds start time even when no code loads",()=>{
  const {workers,c,payload,error,create}=harness();
  c.start(payload);
  vi.advanceTimersByTime(20399);
  expect(error).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("could not load"));
  vi.advanceTimersByTime(120000);
  expect(create).toHaveBeenCalledTimes(2);
  for(const w of workers){
    expect(w.postMessage).not.toHaveBeenCalled();
    expect(w.terminate).toHaveBeenCalledTimes(1);
  }
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["cancel","pending","running"])("removes listeners and timers on %s cleanup",state=>{
  const {workers,c,payload,error,reply}=harness();
  c.start(payload);
  const w=workers[0],late=w.onmessage;
  if(state==="pending")w.onerror?.(failed());
  if(state==="running")send(w,ready);
  c.terminate();
  late?.(message(ready));late?.(message({sequence:2}));
  vi.advanceTimersByTime(60000);
  expect(workers.length).toBe(1);
  expect(w.terminate).toHaveBeenCalledTimes(1);
  expect(w.postMessage).toHaveBeenCalledTimes(state==="running"?1:0);
  expect(error).not.toHaveBeenCalled();expect(reply).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["unexpected","load","decode","encode","restart"])("holds a %s fault without ever replaying the calculation",kind=>{
  const {workers,c,payload,error,reply}=harness();
  c.start(payload);
  const w=workers[0];
  if(kind==="encode")w.postMessage.mockImplementationOnce(()=>{throw Error("internal");});
  send(w,kind==="unexpected"?{}:ready);
  if(kind==="decode")w.onmessageerror?.(message(null));
  if(kind==="load")w.onerror?.(failed());
  if(kind==="restart")send(w,ready);
  send(w,{sequence:3});
  vi.advanceTimersByTime(60000);
  expect(error).toHaveBeenCalledTimes(1);
  expect(error.mock.calls[0][0]).not.toContain("internal");
  expect(workers).toHaveLength(1);
  expect(reply).not.toHaveBeenCalled();
  expect(w.postMessage).toHaveBeenCalledTimes(kind==="unexpected"?0:1);
  expect(w.terminate).toHaveBeenCalledTimes(1);
});
