"use client";
import {useState,type ChangeEvent} from "react";
import {Action,Jump} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {BOUNDS,readBook,type Book} from "@/domain/studio/format";
import {Head,Menu} from "../controls";
import {message,useStudio} from "../context";
import type {Controller,Library} from "./use-merge";
import {MAX_REVIEW_BYTES} from "./worker";

export function OpenFile({controller:c}:{controller:Controller}){
  const open=(e:ChangeEvent<HTMLInputElement>)=>{
    const file=e.currentTarget.files?.[0];
    e.currentTarget.value="";
    if(!file)return;
    if(file.size>MAX_REVIEW_BYTES){c.warn("Use a review up to 768 KiB.");return;}
    void c.run(async()=>({text:await file.text()}));
  };
  return <label className="rv-file">Open review<input type="file" accept=".json,application/json"
    aria-label="Open review file" onChange={open} disabled={c.busy}/></label>;
}

export function Sources({controller:c,library}:{controller:Controller;library:Library}){
  const {a,saved,dirty}=useStudio();
  const {guest}=useCloud();
  const keep=c.sheet;
  const from=library.entries.filter(v=>v.parent===saved&&v.id!==saved);
  const [selected,set]=useState(()=>keep?["old0","old1","old2"]:["current",from[0]?.id??"",from[1]?.id??""]);
  const [files,attach]=useState<Record<string,{name:string;book:Book}>>({});
  const options=[
    {label:a.root.name+" · "+(saved&&!dirty?saved.slice(3,11):"Open system"),value:"current"},
    ...(keep?keep.file.books.map((_,i)=>({label:"Previous "+["base","left","right"][i]+" · "+
      [keep.sources.base,keep.sources.left,keep.sources.right][i].slice(3,11),value:"old"+i})):[]),
    ...Object.entries(files).map(([value,file])=>({value,label:file.name})),
    ...library.entries.filter(s=>s.id!==saved||dirty).map(s=>({value:s.id,label:s.name+" · "+s.id.slice(3,11)}))
  ];
  const pick=(index:number,key:string)=>set(old=>old.map((x,i)=>i===index?key:x));
  async function upload(index:number,e:ChangeEvent<HTMLInputElement>){
    const file=e.currentTarget.files?.[0];
    e.currentTarget.value="";
    if(!file)return;
    try{
      if(file.size>BOUNDS.bytes)throw Error("Choose a system up to 240 KiB.");
      const book=readBook(JSON.parse(await file.text()));
      const key="file"+index;
      attach(old=>({...old,[key]:{book,name:file.name}}));pick(index,key);c.warn("");
    }catch(error){c.warn(message(error));}
  }
  async function source(value:string){
    if(value==="current")return a.book;
    if(keep&&value.startsWith("old"))return keep.file.books[Number(value.slice(-1))];
    if(files[value])return files[value].book;
    return (await library.get(value)).book;
  }
  const compare=()=>c.run(async()=>{
    const [base,left,right]=await Promise.all(selected.map(source));
    return {books:[base,left,right],picks:{}};
  });
  return <>
    <Head title="Compare versions" detail="Choose a common base and two drafts. Compare changes before saving a new version.">
      {keep&&<Action disabled={c.busy} onClick={()=>c.choose(false)}>Cancel</Action>}
      <OpenFile controller={c}/>
    </Head>
    <div className="rv-sources">
      {["Base","Left draft","Right draft"].map((label,i)=><section key={label}>
        <Menu label={label} options={options} value={selected[i]} choose={v=>pick(i,v)} placeholder="Choose a version" disabled={c.busy}/>
        <label className="rv-file">Import system<input type="file" aria-label={"Import "+label.toLowerCase()} disabled={c.busy}
          accept=".json,application/json" onChange={e=>void upload(i,e)}/></label>
      </section>)}
    </div>
    <div className="rv-tools"><p>{guest?"Files and versions stay in this tab.":"Use saved versions with a common ancestor to record a merge."}</p>
      <Action primary disabled={c.busy||selected.some(v=>!v)} onClick={()=>void compare()}>Compare versions</Action></div>
    {library.error&&<p role="alert">{message(library.error)}</p>}
    <section className="st-block st-list">
      <h3>Research program</h3>
      <p>Two teams change how they review findings. Both drafts fit 16 slots. Check what happens when they share the same pool.</p>
      <div className="st-actions">
        <Jump href="/studio?example=research&view=review&case=teams">Compare teams</Jump>
        <Jump href="/studio?example=research&view=review&case=conflict">Resolve a conflict</Jump>
      </div>
    </section>
  </>;
}
