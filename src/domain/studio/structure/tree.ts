import {z} from "zod";
import type {Assembly,Scope,Wire} from "../assemble";
import {address,BOUNDS,fail,join,within,type Part} from "../format";
import {influenceWire} from "../impact";

export type Direction="wiring"|"influence";
export type Item={
  id:number;path:string;name:string;kind:Part["kind"];depth:number;parent:number;
  // Preorder interval [id,end). Leaf interval [lo,hi). One empty system
  // occupies one position so an interface without quantities stays visible.
  end:number;lo:number;hi:number;children:number[];key:string;definition:string;
  inside:number;incoming:number;outgoing:number;systems:number;variables:number;
  checks:number;aliases:number;height:number;
};
export type Edge={rank:number;wire:Wire;from:number;to:number;owner:number};
export type Structure={
  a:Assembly;direction:Direction;items:Item[];paths:Map<string,Item>;tips:Item[];
  edges:Edge[];families:Map<string,Item[]>;omitted:number;
};
export function contains(root:Item,index:number){return index>=root.id&&index<root.end;}
export const tipCount=(item:Item)=>item.hi-item.lo;
export function boundary(x:Structure,path:string){
  return x.paths.get(path)??fail("Choose an existing system or part.");
}
export function locate(x:Structure,scope:string,path:string){
  const root=boundary(x,scope);
  if(root.kind!=="system")fail("Start the diagram at a system.");
  const item=boundary(x,path);
  if(!contains(root,item.id))fail("Choose an occurrence inside this system.");
  return item;
}

export function indexStructure(a:Assembly,direction:Direction="wiring"):Structure{
  if(direction!=="wiring"&&direction!=="influence")fail("Choose wiring or influence.");
  const items:Item[]=[],paths=new Map<string,Item>(),families=new Map<string,Item[]>(),tips:Item[]=[];
  function build(path:string,owner:Scope,parent:number,depth:number):Item{
    const scope=a.scopes.get(path);
    const v=a.variables.get(path);
    if(!scope&&!v)fail("Missing occurrence in the installed system.");
    const definition=(scope??owner).definition.id;
    const key=scope?definition:definition+"."+v!.part.id;
    const n:Item={
      id:items.length,path,name:scope?.name??v!.part.name,kind:scope?"system":v!.part.kind,depth,parent,
      end:0,lo:tips.length,hi:0,children:[],key,definition,
      inside:0,incoming:0,outgoing:0,systems:scope?1:0,variables:v?1:0,checks:0,
      aliases:a.sharing?.members.has(path)?1:0,height:0
    };
    paths.set(path,n);items.push(n);
    const family=families.get(key)??[];
    family.push(n);families.set(key,family);
    if(scope)for(const part of scope.definition.parts){
      const child=build(join(path,part.id),scope,n.id,depth+1);
      n.children.push(child.id);
      n.height=Math.max(n.height,child.height+1);
    }
    if(!n.children.length)tips.push(n);
    n.end=items.length;n.hi=tips.length;
    return n;
  }
  build("",a.root,-1,0);
  for(const q of a.goals)if(q.min!==undefined||q.max!==undefined)paths.get(q.variable)!.checks++;
  const edges:Edge[]=[];
  // Add each internal link just once at its lowest common ancestor.
  // Propagate crossing counts only along the two paths below that owner.
  for(const [rank,w] of a.wires.entries()){
    const wire=direction==="wiring"?w:influenceWire(a,w);
    if(!wire)continue;
    const from=paths.get(wire.source)!.id,to=paths.get(wire.target)!.id;
    let left=items[from],right=items[to];
    while(left.id!==right.id){
      if(left.depth>=right.depth){left.outgoing++;left=items[left.parent];}
      else{right.incoming++;right=items[right.parent];}
    }
    left.inside++;
    edges.push({rank,from,to,owner:left.id,wire});
  }
  for(let j=items.length-1;j>0;j--){
    const n=items[j],p=items[n.parent];
    p.inside+=n.inside;p.variables+=n.variables;p.systems+=n.systems;p.checks+=n.checks;p.aliases+=n.aliases;
  }
  return {a,direction,items,paths,tips,edges,families,omitted:a.wires.length-edges.length};
}

export function crossings(x:Structure,n:Item){
  const inside:Edge[]=[],incoming:Edge[]=[],outgoing:Edge[]=[];
  for(const e of x.edges){
    const from=contains(n,e.from),to=contains(n,e.to);
    if(from&&to)inside.push(e);
    else if(from)outgoing.push(e);
    else if(to)incoming.push(e);
  }
  return {inside,incoming,outgoing};
}

export const layoutSettings=z.strictObject({
  depth:z.number().int().min(1).max(BOUNDS.depth+1).default(3),
  focus:z.union([address,z.literal("")]).optional()
});
export type Request=z.input<typeof layoutSettings>;
export type Group={from:number;to:number;edges:Edge[]};
export type Partition={
  index:Structure;root:Item;focus:Item;shown:Item[];ends:Item[];level:number;levels:number;
  groups:Group[];folded:number;drawn:number;owner:Int32Array;
};

/** Pin one address by opening the branches which contain it. The leaf
 * intervals and every unrelated branch retain their original coordinates. */
export function partition(index:Structure,scope:string,query:Request={},reveal?:string):Partition{
  const result=layoutSettings.safeParse(query);
  if(!result.success)fail("Choose a valid depth and an absolute focus path.");
  const {depth:level,focus:path=scope}=result.data;
  const focus=locate(index,scope,path);
  const other=reveal===undefined?undefined:locate(index,scope,reveal);
  const root=boundary(index,scope);
  const shown:Item[]=[],ends:Item[]=[],owner=new Int32Array(index.items.length).fill(-1);
  let levels=0,folded=0,drawn=0;
  function visit(item:Item){
    const d=item.depth-root.depth;
    levels=Math.max(d,levels);
    shown.push(item);
    const open=item!==focus&&contains(item,focus.id)||other&&item!==other&&contains(item,other.id);
    if(item.children.length&&(d<level||open)){
      for(const child of item.children)visit(index.items[child]);
    }else{
      ends.push(item);owner.fill(item.id,item.id,item.end);
    }
  }
  visit(root);
  const pairs=new Map<number,Group>();
  for(const edge of index.edges){
    const from=owner[edge.from],to=owner[edge.to];
    if(from<0||to<0)continue;
    if(from===to){folded++;continue;}
    const k=from*owner.length+to;
    const pair=pairs.get(k)??{from,to,edges:[]};
    pair.edges.push(edge);pairs.set(k,pair);
    drawn++;
  }
  if(drawn+folded!==root.inside)fail("The view lost one or more connections.");
  return {index,root,focus,level,levels,shown,ends,owner,drawn,folded,groups:[...pairs.values()]};
}

export function findItems(x:Structure,root:Item,text:string){
  const term=text.trim().toLowerCase();
  if(!term)return root.children.map(id=>x.items[id]);
  return x.items.slice(root.id,root.end).filter(n=>[n.path,n.name,n.key,n.kind].some(v=>v.toLowerCase().includes(term)));
}

export function ancestry(x:Structure,root:Item,n:Item){
  if(!within(n.path,root.path))fail("This occurrence lies outside the diagram.");
  const parents:Item[]=[];
  for(let p=n;;p=x.items[p.parent]){
    parents.push(p);
    if(p===root)break;
  }
  return parents.reverse();
}
