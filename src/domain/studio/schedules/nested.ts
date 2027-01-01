import { assemble } from "../assemble";
import type { Book } from "../format";
import type { Preference } from "../progress";
import type { Study } from "../study";
import { coordinatePolicy } from "./coordination";
import { dispatch } from "./dispatch";
import { rehearsePolicy } from "./rehearse";

export type NestOptions={order:number;mode:"observe"|Preference};
export type NestRequest={
  book:Book; data:Study; study?:string; candidate:number; control:number[]; nested:NestOptions;
};
export type NestResult=ReturnType<typeof nestedPolicy>;

export function nestedPolicy({book,data,candidate,study,control,nested:{order,mode}}:NestRequest) {
  const d=dispatch(data,candidate,{control});
  const a=assemble(book);
  if(mode==="observe")return {mode,...rehearsePolicy(a,data,d,order,study)} as const;
  return {mode,...coordinatePolicy(a,data,d,order,mode,study)} as const;
}
