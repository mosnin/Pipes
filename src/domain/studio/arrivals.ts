import type { Sampler } from "@/domain/dynamics/simulate";
import { type Assembly,control } from "./assemble";
import { fail } from "./format";
import { capacity } from "./capacity";

export type Arrival={tick:number;values:Record<string,number>};

// Complete all writes at a tick as one batch, then let the scenario read
// sensors and choose separate controls. At a half step the last values
// persist. Only the original model supplies initial stocks and delay lines.
export function withArrivals(
  a:Assembly,program:Arrival[],stride:number,
  scenario?:{initial:Record<string,number>;sample:Sampler}
):Sampler {
  const {start,stop,dt}=a.book.time;
  const steps=Math.round((stop-start)/dt);
  if(!program.length||program.length>64)fail("Use one to 64 distinct completion ticks.");
  const times=new Map<number,Record<string,number>>();
  let position=0,values:Record<string,number>={};
  for(const e of program){
    if(!Number.isSafeInteger(e.tick)||e.tick<=position||e.tick>steps)
      fail("Merge simultaneous changes and put completion ticks in increasing order inside the simulation.");
    control(a,e.values);
    const paths=Object.keys(e.values);
    if(!paths.length||paths.some(p=>Object.hasOwn(values,p)||scenario&&Object.hasOwn(scenario.initial,p)))
      fail("Assign each parameter to just one change or scenario control.");
    values={...values,...e.values};
    if(Object.keys(values).length>64)fail("Use at most 64 setting changes.");
    if(capacity(a,values).some(d=>!d.fits||d.declared<d.shares.length))
      fail("An intermediate configuration has insufficient capacity.");
    times.set(e.tick*stride,values);
    position=e.tick;
  }
  let active:Record<string,number>={};
  return (t,k,observe)=>{
    active=times.get(k)??active;
    if(!scenario)return {values:active};
    const next=scenario.sample(t,k,input=>observe({...input,values:{...active,...input.values}}));
    return {...next,values:{...active,...next.values}};
  };
}
