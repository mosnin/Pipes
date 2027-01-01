import {tipCount,type Item,type Partition} from "./tree";
export type Shape="layers"|"rings";
export type Box={x:number;y:number;w:number;h:number};
export type Arc={inner:number;outer:number;start:number;end:number};
export type Place={id:number;path:string;middle:number;angle:number;depth:number;terminal:boolean;box:Box;arc:Arc};
export type Diagram={width:number;height:number;shape:Shape;places:Map<number,Place>;origin:number;base:number;radius:number};
type XY=[number,number];
const tau=Math.PI*2;
const dec=(a:number)=>Math.round(a*1e3)/1e3;
const coord=([x,y]:XY)=>dec(x)+" "+dec(y);
export const polar=(r:number,t:number):XY=>[r*Math.sin(t),-r*Math.cos(t)];

export function arrange(view:Partition,width:number,height:number,shape:Shape):Diagram{
  const {root,shown,levels,owner}=view;
  const w=Math.max(280,Math.round(width)),count=tipCount(root);
  const inset=w<480?10:18;
  const origin=(w-2*inset)/count;
  const min=levels*26+202;
  const h=shape==="rings"?Math.max(216,Math.round(height)):Math.max(height,min);
  const radius=Math.min(h/2,w/2)-inset;
  const base=Math.round(Math.max(120,h*.53));
  const row=levels?Math.min(58,(base-92)/levels):26;
  const band=Math.min(53,radius*.52/Math.max(1,levels));
  const places=new Map<number,Place>();
  for(const n of shown){
    if(n===root)continue;
    const depth=n.depth-root.depth;
    const terminal=owner[n.id]===n.id;
    const x=inset+origin*(n.lo-root.lo),y=10+(depth-1)*row;
    const start=tau*(n.lo-root.lo)/count,end=tau*(n.hi-root.lo)/count;
    const box={x,y,w:origin*tipCount(n),h:terminal?base-y:row};
    const arc={inner:terminal?radius-levels*band:radius-depth*band,outer:radius-(depth-1)*band,start,end};
    places.set(n.id,{id:n.id,path:n.path,middle:x+box.w/2,angle:(start+end)/2,depth,terminal,box,arc});
  }
  return {width:w,height:h,shape,places,origin,base,radius};
}

export function sector({inner,outer,start,end}:Arc){
  // Do not erase extremely narrow leaves or leave a seam in a one-child ring.
  const pad=Math.min((end-start)*.12,1/outer);
  const a=start+pad/2,b=end-pad/2;
  const r=Math.max(inner+.001,outer-Math.min((outer-inner)*.15,1.2));
  const flag=b-a>Math.PI?1:0;
  return "M"+coord(polar(r,a))+"A"+dec(r)+" "+dec(r)+" 0 "+flag+" 1 "+coord(polar(r,b))+
    "L"+coord(polar(inner,b))+"A"+dec(inner)+" "+dec(inner)+" 0 "+flag+" 0 "+coord(polar(inner,a))+"Z";
}

export function middle(view:Partition,node:Item){
  return ((node.lo+node.hi)*.5-view.root.lo)*tau/tipCount(view.root);
}

function curve(view:Partition,diagram:Diagram,from:number,to:number):[XY,XY,XY,XY]{
  const a=diagram.places.get(from)!,b=diagram.places.get(to)!;
  if(diagram.shape==="layers"){
    const {base,width,height}=diagram;
    const left=a.middle,right=b.middle,span=Math.abs(left-right);
    const distance=Math.sqrt(span/width);
    const h=Math.min(height-base-13,13+distance*(height-base-19))*(left>right ? .84 : 1);
    const y=base+3;
    return [[left,y],[left,y+h*4/3],[right,y+h*4/3],[right,y]];
  }
  // Draw only through the free center. Bend each end toward its local
  // ancestor. Closely related connections share a lane without changing
  // the endpoints or representing a new connection at the crossing.
  const r=a.arc.inner-2;
  const control=(place:Place)=>{
    const node=view.index.items[place.id],parent=view.index.items[node.parent];
    const target=middle(view,parent);
    const center=parent===view.root?place.angle:place.angle*.4+target*.6;
    return polar(r*.56,center);
  };
  const ap=control(a),bp=control(b);
  const q=from>to ? .09 : -.09;
  const bend=([x,y]:XY):XY=>[x-q*y,y+q*x];
  return [polar(r,a.angle),bend(ap),bend(bp),polar(r,b.angle)];
}

export function connector(view:Partition,diagram:Diagram,from:number,to:number){
  const [a,b,c,d]=curve(view,diagram,from,to);
  return "M"+coord(a)+"C"+[b,c,d].map(coord).join(" ");
}

export type Through={enter:number;exit:number;inside:number};
// Count selected wires at their displayed endpoints. A folded wire is
// counted once, even when the two endpoints alias a shared quantity.
export function through(view:Partition,ranks:ReadonlySet<number>){
  const cells=new Map<number,Through>();
  function get(i:number){
    const prev=cells.get(i);
    if(prev)return prev;
    const row={enter:0,exit:0,inside:0};
    cells.set(i,row);
    return row;
  }
  for(const e of view.index.edges){
    if(!ranks.has(e.rank))continue;
    const a=view.owner[e.from],b=view.owner[e.to];
    if(a<0||b<0)continue;
    if(a===b)get(a).inside++;
    else{get(a).exit++;get(b).enter++;}
  }
  return cells;
}

// Arrow direction is the tangent to the same cubic that forms the wire.
// Fall back to a quieter stretch on crowded paths. Thin the arrows only,
// never the underlying selectable wires.
export function directionMarks(view:Partition,diagram:Diagram,ids:number[]){
  const taken=new Set<number>();
  const result:{id:number;x:number;y:number;angle:number;t:number}[]=[];
  for(const id of ids){
    if(result.length>=180)break;
    const group=view.groups[id];
    const [a,b,c,d]=curve(view,diagram,group.from,group.to);
    for(const t of [.64,.4,.77,.27,.51,.86]){
      const s=1-t;
      const axis=(i:0|1)=>{
        const u=a[i]*s+b[i]*t,v=b[i]*s+c[i]*t,w=c[i]*s+d[i]*t;
        const m=u*s+v*t,n=v*s+w*t;
        return [m*s+n*t,n-m];
      };
      const [x,dx]=axis(0),[y,dy]=axis(1);
      if(Math.hypot(dx,dy)<3||Math.hypot(x-a[0],y-a[1])<9||Math.hypot(x-d[0],y-d[1])<9)continue;
      const block=Math.floor(y/11)*1000000+Math.floor(x/11);
      if(taken.has(block))continue;
      for(const row of [-1000000,0,1000000])for(const col of [-1,0,1])taken.add(block+row+col);
      result.push({id,x:dec(x),y:dec(y),angle:dec(Math.atan2(dy,dx)*180/Math.PI),t});
      break;
    }
  }
  return result;
}
