import type {Study} from "@/domain/studio/separation/study";

export type Tab="paths"|"cuts"|"folds"|"pairs"|"wires"|"causes";
export type Group="near"|"far"|"always"|"sometimes"|"never"|"omitted"|"all"|"including"|"omitting";
export type Panel={tab:Tab;route?:number;group?:Group;bundle?:number;rank?:number;event?:number;charge?:number};
export type Controls={
  r:Study;panel:Panel;visit:(view:Panel)=>void;marked:number[];point:(rank?:number)=>void;
  omit:(wires:number[])=>void;
};
export function marked(r:Study,p:Panel):number[]{
  const {analysis:a}=r;
  if(p.tab==="paths")return p.route!==undefined?a.routes[p.route]??[]:a.routes.flat();
  if(p.tab==="folds")return r.hops.flatMap(h=>h.ranks);
  if(p.tab==="pairs")return p.rank===undefined?[]:[p.rank,...a.pairs.partners(p.rank)];
  if(p.tab==="wires"&&p.rank!==undefined)return [p.rank];
  if(p.bundle!==undefined)return (r.view.groups[p.bundle]?.edges??[]).map(e=>e.rank);
  switch(p.group){
    case "near":case "far":return a[p.group].crossing;
    case "always":case "sometimes":case "never":return a[p.group];
    case "omitted":return [...r.omit];
    case "including":case "omitting":return a.choose(p.rank!)[p.group]?.crossing??[];
    default:return r.lines.map(e=>e.rank);
  }
}
