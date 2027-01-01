"use client";

import {useCallback,useLayoutEffect,useRef,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {ChevronLeft,ChevronRight} from "@/components/ui/icon";
import {useStudio} from "./context";

const tools=["Checks","Sensitivity","Tuning","Continuous","Choice","Timing","Capacity","Experiment","Schedules","Resilience","Placement","Evidence","Reliability","Architecture","Sweep","Sizing","Invariance","Adaptive","Joint","Signals","Stability","Calibration","Decisions"] as const;

// Keep native horizontal scrolling and keyboard focus. Align the current
// tool on entry and trim just the partial labels at the viewport edges.
export function EvaluationRail(){
  const {mode,change}=useStudio();
  const ref=useRef<HTMLElement>(null);
  const [more,set]=useState({left:false,right:false});
  const measure=useCallback(()=>{
    const el=ref.current;
    if(!el)return;
    const rect=el.getBoundingClientRect();
    const buttons=Array.from(el.querySelectorAll("button"),b=>b.getBoundingClientRect());
    const left=el.scrollLeft>.5,right=el.scrollWidth-el.clientWidth-el.scrollLeft>.5;
    const head=buttons.find(b=>b.left<rect.left-.5&&b.right>rect.left);
    const tail=buttons.find(b=>b.left<rect.right&&b.right>rect.right+.5);
    const insetLeft=head?Math.ceil(head.right-rect.left):0;
    const insetRight=tail?Math.ceil(rect.right-tail.left):0;
    el.style.clipPath=insetLeft+insetRight<rect.width-30?"inset(0 "+insetRight+"px 0 "+insetLeft+"px)":"";
    set(old=>old.left===left&&old.right===right?old:{left,right});
  },[]);
  const show=useCallback((button:HTMLElement,fromStart=false)=>{
    const el=ref.current;
    if(!el)return;
    const area=el.getBoundingClientRect(),b=button.getBoundingClientRect();
    if(b.right>area.right||b.left<area.left||fromStart){
      let start=button;
      if(!fromStart&&b.right>area.right){
        while(start.previousElementSibling instanceof HTMLElement&&
          b.right-start.previousElementSibling.getBoundingClientRect().left<=area.width-8)start=start.previousElementSibling;
      }
      el.scrollLeft+=start.getBoundingClientRect().left-area.left-3;
    }
    measure();
  },[measure]);
  useLayoutEffect(()=>{
    const el=ref.current;
    if(!el)return;
    const reveal=()=>{
      const selected=el.querySelector<HTMLElement>('[aria-pressed="true"]');
      if(selected)show(selected);
    };
    const observer=new ResizeObserver(reveal);
    observer.observe(el);
    for(const child of el.children)observer.observe(child);
    reveal();
    return ()=>observer.disconnect();
  },[mode,show]);
  const page=(right:boolean)=>{
    const el=ref.current;
    if(!el)return;
    const area=el.getBoundingClientRect();
    const all=Array.from(el.querySelectorAll("button"));
    if(right){
      const next=all.find(item=>item.getBoundingClientRect().right>area.right+.5);
      if(next)show(next,true);
    }else{
      const end=all.reverse().find(item=>item.getBoundingClientRect().left<area.left-.5);
      if(!end)return;
      const edge=end.getBoundingClientRect().right;
      let start=end;
      while(start.previousElementSibling instanceof HTMLButtonElement&&
        edge-start.previousElementSibling.getBoundingClientRect().left<=area.width-8)start=start.previousElementSibling;
      show(start,true);
    }
  };
  return <>
    <nav className="st-segments" aria-label="Evaluation tools" ref={ref} onScroll={measure}>
      {tools.map(text=><SurfaceButton key={text} type="button" aria-pressed={mode===text} onClick={()=>change(text)}
        onFocus={e=>show(e.currentTarget)}>{text==="Choice"?"Policy":text}</SurfaceButton>)}
    </nav>
    {(more.left||more.right)&&<span className="st-tool-pages">
      <SurfaceButton type="button" surface="icon" disabled={!more.left} aria-label="Earlier evaluation tools" onClick={()=>page(false)}><ChevronLeft/></SurfaceButton>
      <SurfaceButton type="button" surface="icon" disabled={!more.right} aria-label="Later evaluation tools" onClick={()=>page(true)}><ChevronRight/></SurfaceButton>
    </span>}
  </>;
}
