export const captions={
  violation:"Outside limits",local:"Local failure",gap:"Contract gap",blocked:"Held",verified:"Verified"
};
export const sides=["boundary","local","installed"] as const;
export const lane={boundary:"Port contracts",local:"Local equations",installed:"Installed system"};
export function approximate(value:string){
  const [n,d="1"]=value.split("/");
  return Number(n)/Number(d);
}
export function formula(terms:Record<string,string>){
  const out=Object.entries(terms).filter(([,v])=>v!=="0").map(([k,v],i)=>{
    const sign=v.startsWith("-")?(i?" − ":"−"):i?" + ":"";
    const n=v.replace(/^-/,"");
    return sign+(k?(n==="1"?"":n+" × ")+k:n);
  });
  return out.join("")||"0";
}
export function decimal(text:string){
  if(!text.includes("/")&&text.length<9)return text;
  return text.length>18?"≈ "+Number(approximate(text).toPrecision(6)):text;
}
