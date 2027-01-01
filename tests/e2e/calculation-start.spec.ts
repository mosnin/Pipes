import {test,expect} from "@playwright/test";

for(const width of [1440,390,1024,320])test("starts a handoff after a failed module load without replaying data at "+width,async({page})=>{
  test.setTimeout(122000);
  await page.setViewportSize({width,height:870});
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  const fail=width===1024||width===320;
  const stall=width===320;
  await page.addInitScript(({fail,stall})=>{
    const audit={opens:0,ends:0,starts:0,rejected:0,duplicates:0};
    Object.assign(window,{workerAudit:audit});
    const BrowserWorker=window.Worker;
    window.Worker=new Proxy(BrowserWorker,{
      construct(ctor,args){
        audit.opens++;
        if(fail||audit.opens===1){
          const broken={
            terminate(){audit.ends++;},
            postMessage(){audit.rejected++;},
            onerror:null as null|((e:ErrorEvent)=>void)
          };
          if(!stall)setTimeout(()=>broken.onerror?.(new ErrorEvent("error")),10);
          return broken;
        }
        const active=Reflect.construct(ctor,args) as Worker;
        const send=active.postMessage.bind(active);
        let started=false;
        active.postMessage=(item:unknown)=>{
          if(!started){audit.starts++;started=true;}
          else if(item&&typeof item==="object"&&"book" in item)audit.duplicates++;
          send(item);
        };
        return active;
      }
    });
  },{fail,stall});
  const audit=()=>page.evaluate(()=>Reflect.get(window,"workerAudit"));
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=transfer&view=transition&panel=handoff",
    {waitUntil:"domcontentloaded",timeout:70000});
  const view=page.locator(".studio");
  await expect(view).toHaveAttribute("data-ready","true",{timeout:42000});
  if(fail){
    await expect(view.getByRole("alert")).toContainText("worker could not load",{timeout:32000});
    expect(await audit()).toEqual({opens:2,ends:2,starts:0,rejected:0,duplicates:0});
    await expect(view.getByRole("region",{name:"Handoff project"})).toHaveCount(0);
    await expect(view.getByRole("button",{name:"Stop",exact:true})).toHaveCount(0);
  }else{
    await expect(view.getByRole("region",{name:"Handoff project"})).toContainText("4 tasks · 2 reviews",{timeout:48000});
    expect(await audit()).toEqual({opens:3,ends:1,starts:2,rejected:0,duplicates:0});
  }
  expect(errors).toEqual([]);
});
