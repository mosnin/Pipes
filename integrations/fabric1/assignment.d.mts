export type AssignmentBook={
  skills:Record<string,{tools:string[];proof:string;description:string}>;
  tools:Record<string,{effect:"read"|"write"|"destructive"|"external";needs:string[];bytes:number;proof:string}>;
};
export type Assignment={
  format:"fabric1.assignment.v1";mode:"read"|"task";skills:string[];capabilities:string[];mcpTools:string[];
  changes:string[];omitted:string[];procedures:string[];contracts:string[];descriptorBytes:number;
};
export const limits:{skills:number;tools:number};
export function canonical(value:unknown):string;
export function contract(tool:unknown):string;
export function assignment(book:AssignmentBook,request:unknown):Assignment|{error:string;skills?:string[]};
export function review(book:AssignmentBook,saved:unknown):Assignment|undefined;
export type AssignmentCheck={
  connection:"Fabric1"|"Admetos";status:"matched"|"blocked";required:number;matched:number;
  missing:string[];changed:string[];extra?:number;requests:number;resultBytes:number;checkedAt:number;
};
export function finding(plan:Assignment,saved:unknown,id:string):AssignmentCheck|undefined;
export type Inventory={
  format:"fabric1.catalog-check.v1";source:"Fabric1"|"Admetos"|"Manifest";kit:string;checkedAt:number;
  required:number;matched:number;missing:string[];changed:string[];skills:number;read:number;task:number;
};
export function coverage(book:AssignmentBook,source:string,observed:Map<string,string>,kit:string,checkedAt:number):Inventory|undefined;
export function declarations(book:AssignmentBook,value:unknown,kit:string,checkedAt:number):Inventory|undefined;
export function inventory(book:AssignmentBook,value:unknown,kit:string):Inventory|undefined;
