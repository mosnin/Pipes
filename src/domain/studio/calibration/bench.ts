import type { StudyInput } from "../study";

// Independent closed form, rounded to the sample instrument precision.
// The data are generated once by a separate physical assumption. The fitter
// receives only numeric traces. It never reads hidden coefficients.
export function coolingBench():StudyInput {
  const runs=[{load:20,speed:1},{load:12,speed:.75},{load:32,speed:1.1},{load:38,speed:.9}];
  const round=(x:number)=>Math.round(x*100)/100;
  const errors=[.08,-.04,-.13,.03,.09,.01,-.06,.12,-.08,.04,-.01];
  const traces=runs.map(({load,speed},k)=>[.05,.1,.2,.3,.45,.65,.85,1,1.25,1.6,2].map((time,i)=>{
    const transfer=2*speed;
    const released=load*(1-Math.exp(-time*transfer/.8));
    return [time,round(293.15+released/transfer+errors[(i+3*k)%errors.length]),
      round(released+errors[(i*3+k)%errors.length]*2)];
  }));
  return {
    axes:[{path:"rack.body.capacity",values:[.6,.8,1]},{path:"loop.transfer",values:[1.6,2,2.4]}],
    design:runs.slice(0,3),validation:runs.slice(3),paired:true,finer:true,maxDrift:.01,
    calibration:{timeUnit:"hour",channels:[
      {path:"outlet",unit:"k",tolerance:.3},{path:"loop.removed",unit:"kwh/hour",tolerance:.6}
    ],traces}
  };
}
