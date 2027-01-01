import type {Assembly} from "../assemble";
import type {Plan as Trial} from "../continuous/model";
import type {Model,Plan} from "./grid";

export function available(a:Assembly,trial:Trial){
  const fixed=new Set([...Object.keys(trial.settings),...trial.inputs.map(x=>x.path)]);
  return [...a.controls.keys()].filter(path=>!fixed.has(path));
}
export function second(value:number){
  const change=value===0?1:Math.abs(value)*.1;
  const next=Number((value+change).toPrecision(10));
  return Number.isFinite(next)&&next!==value?next:0;
}

// A starting draft only. Ask the operator to choose credible values,
// costs and deadlines before running any calculation.
export function fromTrial(a:Assembly,trial:Trial):Model|undefined{
  const [input,setting]=available(a,trial);
  if(!input||!setting||!trial.targets.length)return;
  const base=a.controls.get(input)!;
  return {kind:"system",id:"Installed",unit:"credits",regret:10,horizon:"through",max_wait:2,
    axes:[{name:"condition",levels:["base","higher"],observable:true,path:input,settings:[base,second(base)]}],
    probes:{condition:{cost:1,delay:2}},trial:structuredClone(trial),
    alternatives:[{name:"installed",cost:0,settings:{}},
      {name:"adjusted",cost:10,settings:{[setting]:second(a.controls.get(setting)!)}}]};
}
export function emptyTable():Plan{
  return {kind:"grid",max_wait:2,probes:{demand:{cost:1,delay:2}},
    problem:{id:"Custom",unit:"credits",regret:10,alternatives:["base","reserve"],limits:["excess"],
      axes:[{name:"demand",levels:["low","high"],observable:true}],
      rows:[0,1].map(i=>({at:[i],values:{base:[0,null],reserve:[10,null]}}))}};
}
