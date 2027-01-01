import { strict as assert } from "node:assert";
import { test } from "node:test";
import { shareElements } from "./elements.mjs";

// Every program here is a fixed local fixture, evaluated as an ES module
// so a detached factory sees the same strict-mode receiver as in the app.
const execute = async source => (await import("data:text/javascript;charset=utf-8," + encodeURIComponent(source))).default;
const repeated = body => Array.from({length:16}, (_, i) => body.replaceAll("INDEX",String(i))).join("\n");
const setup = `
  const trace=[];
  const log=value=>(trace.push(value),value);
  function factory(tag,props,key){
    if(this!==undefined)throw Error("Lost detached invocation");
    trace.push([tag,Object.keys(props),props.className,props["aria-label"],props.children,key,arguments.length]);
    return props.children;
  }
  const import_jsx_runtime={
    get jsx(){log("single");return factory},
    get jsxs(){log("list");return factory}
  };
  export default trace;
`;

test("shares repeated calls without moving bindings, side effects or keys",async()=>{
  const code=setup+repeated(`
    {
      const Item=()=>null, className="measured";
      (0, import_jsx_runtime.jsxs)((log("render"),Item.name),{
        "aria-label":log("π INDEX · motor 🌎"), className,
        children:[(0,import_jsx_runtime.jsx)("span",{children:(log("read"),log(INDEX))})]
      },(log("key"),INDEX));
      (0,import_jsx_runtime.jsx)("span",{children:"extra"});
    }`);
  const changed=shareElements(code);
  assert.ok(changed&&changed.length<code.length);
  assert.equal((changed.match(/function __fabricElement/g)||[]).length,2);
  const trace=await execute(changed);
  assert.deepEqual(trace,await execute(code));
  assert.deepEqual(trace.slice(0,6),["list","render","π 0 · motor 🌎","single","read",0]);
});

test("keeps lexical factories, argument counts, control flow and the first thrown error",async()=>{
  const code=setup+`
    function draw(import_jsx_runtime,enabled){
      if(enabled){`+repeated(`
        (0,import_jsx_runtime.jsx)("div",{children:log(INDEX)});
        (0,import_jsx_runtime.jsx)("div",{children:log(INDEX)},void 0);`)+`
      }
    }
    draw(import_jsx_runtime,false);
    draw(import_jsx_runtime,true);
    try{ draw({get jsx(){throw Error("unavailable")}},true) }catch(e){log(e.message)}
    draw({jsx:(_,p)=>log(p.children+1)},true);`;
  const changed=shareElements(code);
  assert.ok(changed);
  const trace=await execute(changed);
  assert.equal(trace.filter(x=>x==="unavailable").length,1);
  assert.deepEqual(trace,await execute(code));
});

test("leaves inferred names, special properties, spreads and ambiguous calls alone",()=>{
  const code=repeated(`
    (0,import_jsx_runtime.jsx)("a",{get title(){return "link"}});
    (0,import_jsx_runtime.jsx)("a",{onClick:()=>log(INDEX)});
    (0,import_jsx_runtime.jsx)("a",{render:function(){}});
    (0,import_jsx_runtime.jsx)("a",{view:class{}});
    (0,import_jsx_runtime.jsx)("a",{__proto__:null});
    (0,import_jsx_runtime.jsx)("a",{[getKey()]:INDEX});
    (0,import_jsx_runtime.jsx)("a",{...more});
    (0,import_jsx_runtime.jsx)(...args);
    (0,import_jsx_runtime.jsx)("a",{children:INDEX},...rest);
    (1,import_jsx_runtime.jsx)("a",{children:INDEX});
    (0,import_jsx_runtime.jsx)?.("b",{children:INDEX});
    import_jsx_runtime.jsx("a",{children:INDEX});
    (0,other.jsx)("a",{children:INDEX});`);
  assert.equal(shareElements(code),undefined);
  assert.equal(shareElements("let __fabricElement0;"+repeated('(0,import_jsx_runtime.jsx)("a",{children:INDEX});')),undefined);
  assert.equal(shareElements('(0,import_jsx_runtime.jsx)("a",{children:1});'),undefined);
});
