import {test,expect} from "@playwright/test";

type Audit={opened:number;rejected:number;accepted:string[];ended:number};
for(const width of [1440,390,1024,320])test("recovers a control worker before delivery and never replays an accepted model at "+width,async({page})=>{
  test.setTimeout(146000);
  await page.setViewportSize({width,height:910});
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(width=>{
    const audit:Audit={opened:0,rejected:0,accepted:[],ended:0};
    Object.assign(window,{controlAudit:audit});
    window.Worker=new Proxy(window.Worker,{
      construct(ctor,args){
        const id=++audit.opened;
        if(id===1||id===4||id===5){
          if(id===1&&width===1440)throw Error("Synthetic startup failure");
          const stub={
            terminate(){audit.ended++;},
            postMessage(){audit.rejected++;},
            onerror:null as null|((e:ErrorEvent)=>void)
          };
          if(id!==1||width!==320)setTimeout(()=>stub.onerror?.(new ErrorEvent("error")),10);
          return stub;
        }
        const worker=Reflect.construct(ctor,args) as Worker;
        const send=worker.postMessage.bind(worker);
        worker.postMessage=(payload:{view:string})=>{
          audit.accepted.push(payload.view);
          if(id===3){
            send(payload);
            worker.onerror?.(new ErrorEvent("error"));
          }else send(payload);
        };
        const end=worker.terminate.bind(worker);
        worker.terminate=()=>{audit.ended++;end();};
        return worker;
      }
    });
  },width);
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=regulator&view=stability",
    {waitUntil:"domcontentloaded",timeout:80000});
  const audit=()=>page.evaluate(()=>(window as Window&{controlAudit?:Audit}).controlAudit);
  const app=page.locator(".studio .iv.fb");
  const verdict=app.locator(".fb-verdict");
  await expect(verdict).toContainText("2 growing",{timeout:62000});
  expect(await audit()).toEqual({opened:2,ended:width===1440?1:2,accepted:["stability"],rejected:0});
  await app.getByRole("button",{name:"Expand all",exact:true}).click();
  const east=app.getByRole("button",{name:"Test boundary east",exact:true});
  await east.click();
  await expect(app.getByRole("alert")).toContainText("calculation stopped");
  await expect(verdict).toContainText("2 growing");
  expect((await audit())?.opened).toBe(3);
  await east.click();
  await expect(app.getByRole("alert")).toContainText("could not load");
  await expect(app.getByRole("alert")).toContainText("last completed result");
  await expect(verdict).toContainText("2 growing");
  const failed=await audit();
  expect(failed).toMatchObject({opened:5,accepted:["stability","stability"],rejected:0});
  await east.click();
  await expect(verdict).toContainText("3 decaying");
  await expect(app.getByRole("alert")).toHaveCount(0);
  expect(await audit()).toEqual({opened:6,ended:width===1440?5:6,accepted:Array(3).fill("stability"),rejected:0});
  expect(errors).toEqual([]);
});
