"use client";

import {useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent} from "react";
import {arrange,connector,directionMarks,through,type Through,polar,sector,type Diagram,type Place,type Shape} from "@/domain/studio/structure/arrange";
import {contains,tipCount,type Item,type Partition} from "@/domain/studio/structure/tree";
import {terms,useSize} from "../context";

export type Filter="incoming"|"outgoing"|"inside"|"all";
export type Look={item?:Item;edge?:number};
export type Overlay={target:Item;marked:Set<number>;omitted:Set<number>;mode:"route"|"cut"|"apparent";gap?:number;retain?:boolean};
type Props={view:Partition;overlay?:Overlay;bundle?:number;inspect:(id:number)=>void;shape:Shape;filter:Filter;zoom:number;show:boolean;look:Look;choose:(n:Item)=>void};
const fit=(s:string,px:number)=>{
  const count=Math.floor(px/6.5);
  return count<3?"":s.length<=count?s:s.slice(0,count-1)+"…";
};

function Name({node:n,p,shape,flow}:{node:Item;p:Place;shape:Shape;flow?:Through}){
  const system=n.kind==="system";
  const {x,y,w,h}=p.box;
  if(shape==="rings"){
    const {inner,outer,start,end}=p.arc;
    const r=(inner+outer)/2;
    const text=fit(n.name,(end-start)*r-15);
    if(outer-inner<16||!text||end-start>5.65)return null;
    const [a,b]=polar(r,p.angle);
    const angle=p.angle*180/Math.PI;
    return <text transform={"translate("+a+" "+b+") rotate("+(angle+(angle>90&&angle<270?180:0))+")"} y={3.7}>{text}</text>;
  }
  if(h>72&&w>=12&&w<Math.min(135,n.name.length*6+17)){
    return <text transform={"translate("+p.middle+" "+(y+h-10)+") rotate(-90)"}
      className="sx-vertical" y={3.7} textAnchor="start">{fit(n.name,h-17)}</text>;
  }
  const name=fit(n.name,w-12);
  if(!name||h<17)return null;
  const count=system&&h>41&&w>=75;
  const mid=count?Math.min(y+h/2,y+54):y+h/2;
  const detail=count&&flow&&h>=126&&w>=Math.max(76,56+(String(flow.enter)+String(flow.exit)).length*6.5);
  return <>
    <text x={p.middle} y={mid+(count?-4:4)}>{name}</text>
    {flow&&detail&&<g className="sx-through">
      <text x={p.middle} y={y+h-34}>{flow.enter} in · {flow.exit} out</text>
      <text x={p.middle} y={y+h-18}>{flow.inside} inside</text>
    </g>}
    {count&&<text x={p.middle} className="sx-count" y={mid+12}>{tipCount(n)} {tipCount(n)===1?"leaf":"leaves"}</text>}
  </>;
}

function connectionPaths(v:Partition,d:Diagram){
  return v.groups.map((g,i)=>({id:i,from:g.from,to:g.to,path:connector(v,d,g.from,g.to),weight:g.edges.length}));
}

const polarMode=(d:Diagram)=>d.shape==="rings"?"translate("+d.width/2+" "+d.height/2+")":undefined;

function DiagramBody({view:v,shape,filter,show,choose,look,d,hover,point,inspect,trace,highlight,overlay}:Props&{
  trace?:number;highlight:(id?:number)=>void;
  d:Diagram;hover?:Item;point:(item?:Item)=>void;
}){
  const {index,focus,root,groups}=v;
  const links=useMemo(()=>connectionPaths(v,d),[v,d]);
  const places=useMemo(()=>[...d.places.values()],[d]);
  const selected=hover??look.item??focus;
  const neutral=!overlay&&selected===root&&look.edge===undefined&&trace===undefined;
  const outgoing=new Set<number>(),incoming=new Set<number>();
  const paths={plain:"",inside:"",incoming:"",outgoing:"",omitted:"",route:"",apparent:"",cut:"",edge:""};
  const currentRanks=overlay&&!hover&&look.edge!==undefined?new Set([look.edge]):overlay&&!hover&&trace!==undefined?
    new Set(groups[trace].edges.map(e=>e.rank)):overlay?.marked;
  const counts=currentRanks?through(v,currentRanks):undefined;
  const arrows:number[]=[];
  const ends=new Set<number>();
  if(show)for(const {id,from,to,path} of links){
    const a=contains(selected,from),b=contains(selected,to);
    if(!hover&&(look.edge!==undefined||trace!==undefined)){
      if(overlay?.retain&&groups[id].edges.some(e=>overlay.marked.has(e.rank))){
        paths[overlay.mode]+=path;
        ends.add(from);ends.add(to);
      }
      if(look.edge!==undefined?groups[id].edges.some(edge=>edge.rank===look.edge):id===trace){
        if(overlay)arrows.push(id);
        paths.edge+=path;ends.add(from);ends.add(to);
      }else paths.plain+=path;
      continue;
    }
    if(overlay){
      const list=groups[id].edges;
      if(list.some(e=>overlay.marked.has(e.rank))){
        arrows.push(id);
        paths[overlay.mode]+=path;ends.add(from);ends.add(to);
      }else if(list.every(e=>overlay.omitted.has(e.rank)))paths.omitted+=path;
      else paths.plain+=path;
      continue;
    }
    const type=a&&b?"inside":a?"outgoing":b?"incoming":"plain";
    if(neutral||type==="plain"||!hover&&filter!=="all"&&filter!==type)paths.plain+=path;
    else{
      paths[type]+=path;
      if(type==="outgoing")outgoing.add(to);
      if(type==="incoming")incoming.add(from);
    }
  }
  function navigate(e:KeyboardEvent<SVGGElement>,p:Place,i:number){
    const n=index.items[p.id];
    const prev=places[i-1]?.id,after=places[i+1]?.id;
    const target=e.key==="ArrowLeft"?prev:e.key==="ArrowRight"?after:
      e.key==="ArrowUp"?n.parent:e.key==="ArrowDown"&&!p.terminal?n.children[0]:
      e.key==="Home"?places[0]?.id:e.key==="End"?places.at(-1)?.id:undefined;
    if(target!==undefined){
      e.preventDefault();
      if(target===root.id){point();choose(root);return;}
      e.currentTarget.ownerSVGElement?.querySelector<SVGGElement>('[data-sx-id="'+target+'"]')?.focus();
    }
    if(e.key==="Enter"||e.key===" "){e.preventDefault();point();choose(n);}
  }
  return <svg className="sx-svg" width={d.width} height={d.height} viewBox={"0 0 "+d.width+" "+d.height}
    role="group" aria-label={(shape==="layers"?"Layers of ":"Rings of ")+root.name}
    onPointerLeave={()=>{point();highlight();}} data-frame={[d.width,d.height,d.base,d.radius].join(" ")}>
    <g transform={polarMode(d)}>
      <g className="sx-wires" data-rest={neutral} aria-hidden="true">
        {Object.entries(paths).map(([k,path])=>path&&<path key={k} className={"sx-"+k} d={path}/>)}
      </g>
      {overlay&&arrows.length>0&&<g className="sx-directions" aria-hidden="true" data-paint={paths.edge?"edge":overlay.mode}>
        {directionMarks(v,d,arrows).map(({id,x,y,angle,t})=>
          <path key={id} data-on={id} data-t={t} transform={"translate("+x+" "+y+") rotate("+angle+")"}
            d="M -5 -3.9 L 5 0 L -5 3.9 L -3.3 0 Z"/>)}
      </g>}
      {show&&links.length>0&&<g className="sx-hits" role="group" aria-label="Displayed connections">
        {links.map(({id,from,to,path,weight})=>
          <path key={id} data-group={id} d={path} role="button"
            tabIndex={id===(trace??0)?0:-1} aria-pressed={id===trace}
            aria-label={index.items[from].path+" to "+index.items[to].path+", "+weight+(weight===1?" wire":" wires")}
            onClick={()=>inspect(id)}
            onPointerEnter={e=>{if(e.pointerType!=="touch")highlight(id);}}
            onPointerLeave={()=>highlight()} onFocus={()=>highlight(id)} onBlur={()=>highlight()}
            onKeyDown={e=>{
              if(e.key==="Enter"||e.key===" "){e.preventDefault();inspect(id);return;}
              const next=e.key==="ArrowLeft"||e.key==="ArrowUp"?id-1:e.key==="ArrowRight"||e.key==="ArrowDown"?id+1:
                e.key==="Home"?0:e.key==="End"?links.length-1:undefined;
              if(next===undefined)return;
              e.preventDefault();
              const k=(next+links.length)%links.length;
              e.currentTarget.parentElement?.querySelector<SVGPathElement>('[data-group="'+k+'"]')?.focus();
            }}/>
        )}
      </g>}
      {places.map((p,i)=>{
        const n=index.items[p.id],r=p.box;
        const current=focus===n,related=selected!==root&&contains(selected,n.id);
        const flow=counts?.get(n.id),folded=flow?.inside;
        const border=ends.has(n.id)||folded?"edge":incoming.has(n.id)?"incoming":outgoing.has(n.id)?"outgoing":"";
        const gap=Math.min(1.4,r.w*.125);
        return <g key={p.id} role="button" data-sx-id={n.id} data-sx-path={n.path} className="sx-cell"
          aria-label={n.path} aria-pressed={current} data-system={n.kind==="system"}
          data-role={!overlay?undefined:overlay.gap===p.id?"gap":n===focus?"from":n===overlay.target?"to":undefined}
          data-flow={flow?[flow.enter,flow.exit,flow.inside].join(" "):undefined}
          data-hidden-wire={folded&&look.edge!==undefined?"true":undefined}
          data-level={p.depth} data-end={p.terminal} data-trace={border}
          data-current={selected===n} data-related={related} data-span={n.lo+" "+n.hi}
          tabIndex={current||focus===root&&i===0?0:-1}
          onClick={()=>{point();choose(n);}}
          onKeyDown={e=>navigate(e,p,i)} onFocus={()=>point(n)} onBlur={()=>point()}
          onPointerEnter={e=>{if(e.pointerType!=="touch")point(n);}} onPointerLeave={()=>point()}>
          <title>{n.name+" · "+n.path}</title>
          {shape==="layers"?<rect x={r.x+gap/2} y={r.y+.7} width={r.w-gap} height={Math.max(.4,r.h-1.4)}
            rx={Math.min(3,r.w*.15)}/>:<path d={sector(p.arc)} data-sector={[p.arc.start,p.arc.end,p.arc.inner,p.arc.outer].join(" ")}/>}
          <Name node={n} p={p} shape={shape} flow={flow}/>
        </g>;
      })}
    </g>
  </svg>;
}

export function SectionDiagram(props:Props){
  const {view,zoom,shape}=props;
  const bounds=useRef<HTMLDivElement>(null);
  const {w,h}=useSize(bounds,410);
  const [choice,point]=useState<Item>();
  const [over,set]=useState<{view:Partition;id:number}>();
  const highlight=(id?:number)=>set(id!==undefined?{view,id}:undefined);
  const hover=choice&&view.index.items[choice.id]===choice&&view.shown.includes(choice)?choice:undefined;
  const d=useMemo(()=>arrange(view,w*zoom,shape==="rings"?h*zoom:h,shape),[view,w,h,zoom,shape]);
  useLayoutEffect(()=>{
    const el=bounds.current;
    if(!el)return;
    const spot=d.places.get(view.focus.id);
    const [x,y]=spot&&shape==="rings"?polar((spot.arc.inner+spot.arc.outer)/2,spot.angle):[0,0];
    el.scrollTo(Math.round((shape==="layers"&&spot?spot.middle:d.width/2+x)-el.clientWidth/2),
      Math.round(shape==="layers"?0:d.height/2+y-el.clientHeight/2));
  },[view.focus,d,shape]);
  const n=hover??props.look.item??view.focus;
  const trace=props.show&&!hover&&!props.look.item?(over?.view===view?over.id:props.bundle):undefined;
  const group=trace===undefined?undefined:view.groups[trace];
  return <div className="sx-chart">
    <div ref={bounds} className="sx-graphic" tabIndex={-1} data-shape={shape}>
      {view.root.children.length?<DiagramBody {...props} d={d} hover={hover} point={point} trace={trace} highlight={highlight}/>:
        <div className="sx-empty">No installed parts in this system. Open a parent or insert a system to view its structure.</div>}
    </div>
    <div className="sx-caption">
      {group?<><div><strong>{view.index.items[group.from].name} → {view.index.items[group.to].name}</strong></div>
        <small>{group.edges.length} {group.edges.length===1?"wire":"wires"}</small></>:<>
      <div><strong>{n.name}</strong><span>{n.path||"Root system"}</span></div>
      <small>{n.kind==="system"?tipCount(n)+(tipCount(n)===1?" leaf":" leaves"):terms[n.kind]}</small></>}
    </div>
  </div>;
}
