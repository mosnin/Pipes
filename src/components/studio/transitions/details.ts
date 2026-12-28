import { useRef } from "react";

export function useDetails(){
  const list=useRef<HTMLDivElement>(null),panel=useRef<HTMLElement>(null);
  function focus(el:HTMLElement|null){
    if(!el)return;
    el.focus({preventScroll:true});
    el.scrollIntoView({block:"start"});
  }
  const reveal=()=>{
    if(list.current&&panel.current&&panel.current.offsetLeft<=list.current.offsetLeft+2)focus(panel.current);
  };
  return {list,panel,reveal,back:()=>focus(list.current)};
}
