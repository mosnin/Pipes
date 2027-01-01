import { acceptableUrl } from "./bus";

type Environment=Record<string,string|undefined>;
function origin(s:string|undefined,prod:boolean){
  if(!s||!acceptableUrl(s))return;
  const u=new URL(s);
  if((prod&&u.protocol!=="https:")||u.origin!==s.replace(/\/+$/,""))return;
  return u.origin;
}
export function connectionsConfig(env:Environment) {
  const prod=env.NODE_ENV==="production";
  const target=origin(env.ADMETOS_CONNECTIONS_URL?.trim(),prod);
  const issuer=origin(env.ADMETOS_ISSUER?.trim(),prod);
  const id=env.ADMETOS_CLIENT_ID?.trim(),secret=env.ADMETOS_CLIENT_SECRET?.trim();
  return target&&issuer&&id&&secret?{target,issuer,id,secret}:null;
}
