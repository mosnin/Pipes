import type { Result as Evaluation } from "../evaluate";

export type Curve = {path:string; low:number; high:number; points:[number,number][]};

/** Keep both extrema of each time bucket in solver order. X is a sample
 * index. Never interpolate a missing peak when reducing for the screen. */
export function curve(path:string,values:ArrayLike<number>):Curve{
  const points:[number,number][]=[];
  const last=values.length-1;
  let low=values[0],high=values[0],prev=-1;
  function emit(i:number){
    if(i<=prev)return;
    const v=values[i];
    points.push([i,v]);prev=i;
    low=Math.min(low,v);high=Math.max(high,v);
  }
  emit(0);
  const width=Math.max(1,Math.ceil((last-1)/80));
  for(let i=1;i<last;i+=width){
    let min=i,max=i;
    for(let j=i+1;j<Math.min(i+width,last);j++){
      if(values[j]<values[min])min=j;
      if(values[j]>values[max])max=j;
    }
    emit(Math.min(min,max));emit(Math.max(min,max));
  }
  emit(last);
  return {path,points,low,high};
}

/** Browser detail is bounded independently of the integration budget. */
export function preview(test:Evaluation,active:string[]){
  const missed=test.readings.filter(r=>r.pass===false);
  return {
    curves:active.slice(0,32).map(path=>curve(path,test.run.series[path])),
    missed:missed.slice(0,24).map(m=>({name:m.name,variable:m.variable,value:m.value,unit:m.unit,min:m.min,max:m.max})),
    start:test.run.times[0],end:test.run.times.at(-1)!
  };
}
