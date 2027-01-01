import {parseAst} from "rolldown/parseAst";

// Operate on the emitted ESM before minification and hashing. Only a
// positional factory call with a plain object is eligible. Pass the JSX
// factory itself first to preserve evaluation order and local bindings.
function plan(call) {
  const {callee,arguments:args,optional}=call;
  if(optional||callee.type!=="SequenceExpression"||callee.expressions.length!==2||
      args.length<2||args.length>3)return;
  const [zero,fn]=callee.expressions;
  if(zero.value!==0||fn.type!=="MemberExpression"||fn.computed||fn.optional||
      !/^import_jsx_runtime(?:\$\d+)?$/.test(fn.object.name)||
      !["jsx","jsxs"].includes(fn.property.name))return;
  const [tag,props,key]=args;
  if(props.type!=="ObjectExpression"||props.properties.length>10||
      tag.type==="SpreadElement"||key?.type==="SpreadElement")return;

  // Static string tags can be shared. Expressions, including component
  // references, always stay in their original lexical scope.
  const fixed=tag.type==="Literal"&&typeof tag.value==="string"&&/^[a-z][\w-]*$/.test(tag.value);
  const values=fixed?[fn]:[fn,tag];
  const fields=[];
  for(const p of props.properties) {
    if(p.type!=="Property"||p.kind!=="init"||p.computed||p.method||
       !["Identifier","Literal"].includes(p.key.type))return;
    const name=p.key.type==="Identifier"?p.key.name:p.key.value;
    if(typeof name!=="string"||name==="__proto__"||!/^[\w-]+$/.test(name))return;
    // Moving an anonymous method into an argument loses inferred names.
    if(["ArrowFunctionExpression","FunctionExpression","ClassExpression"].includes(p.value.type))return;
    values.push(p.value);
    fields.push(name);
  }
  if(key)values.push(key);
  const type=fixed?tag.value:null;
  return {values,fields,type,call,key:!!key,signature:JSON.stringify([type,fields,!!key])};
}

function groups(root) {
  const byShape=new Map();
  const queue=[root];
  while(queue.length){
    const node=queue.pop();
    if(node.type==="CallExpression"){
      const entry=plan(node);
      if(entry){
        const group=byShape.get(entry.signature)??[];
        group.push(entry);byShape.set(entry.signature,group);
      }
    }
    for(const v of Object.values(node)){
      if(v&&typeof v==="object"){
        if(Array.isArray(v)){
          for(const child of v)if(child?.type)queue.push(child);
        }else if(v.type)queue.push(v);
      }
    }
  }
  return Array.from(byShape.values());
}

function definition(name,{values,type,fields,key}){
  const args=values.map((_,i)=>"p"+i);
  const tag=type===null?args[1]:JSON.stringify(type);
  const props=fields.map((k,i)=>JSON.stringify(k)+":"+args[i+(type===null?2:1)]);
  return "\nfunction "+name+"("+args.join(",")+"){return p0("+tag+",{"+props.join(",")+"}"+
    (key?","+args.at(-1):"")+")}";
}

export function shareElements(code) {
  const prefix="__fabricElement";
  if(!code.includes("import_jsx_runtime.jsx")||code.includes(prefix))return;
  const edits=[],defs=[];
  for(const g of groups(parseAst(code))){
    const {type,fields}=g[0];
    const gain=(type?.length??-3)+fields.join("").length+fields.length;
    if(g.length<6||(g.length-1)*gain<70)continue;
    const name=prefix+defs.length;
    defs.push(definition(name,g[0]));
    for(const {call,values} of g){
      // Edit only gaps between values so nested calls keep valid offsets.
      let left=call.start,before=name+"(";
      for(const v of values){
        const wrap=v.type==="SequenceExpression";
        edits.push([left,v.start,before+(wrap?"(":"")]);
        left=v.end;before=wrap?"),":",";
      }
      edits.push([left,call.end,before.slice(0,-1)+")"]);
    }
  }
  if(!defs.length)return;
  let from=0;
  const parts=[];
  for(const [a,b,value] of edits.sort((x,y)=>x[0]-y[0])){
    if(a<from||b<a)throw Error("Overlapping JSX edits.");
    parts.push(code.slice(from,a),value);from=b;
  }
  return parts.join("")+code.slice(from)+"\n"+defs.join("")+"\n";
}
