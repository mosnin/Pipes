import {rational} from "../contracts/model";
import type {Stable} from "./record";
const times=(a:string,b:string)=>rational(a).times(rational(b)).toString();

export function effects(s:Stable,id:number){
  return s.env.states.map((state,j)=>{
    const signed=s.signed[id][j];
    const coefficient=s.matrix[id][j];
    const response=s.comparison[id][j];
    const x=rational(signed);
    return {id:j,coefficient,comparison:response,signed,
      contribution:times(response,state.rate),steady_contribution:times(signed,state.rate),
      forcing:x.n<0n?rational(state.rate).neg().toString():x.n?state.rate:"0"};
  });
}
