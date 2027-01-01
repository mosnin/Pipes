// A refresh reads grant metadata. Issuing or changing a credential must never
// go through this retry path, including after a lost mutation response.
export async function readGrants(signal:AbortSignal, transport:typeof fetch=fetch) {
  const url="/api/settings/tokens";
  const request:RequestInit={method:"GET",cache:"no-store",redirect:"error",signal};
  if(signal.aborted)return;
  const first=await transport(url,request).catch(()=>undefined);
  if(first&&![408,500,502,503,504].includes(first.status))return first;
  if(signal.aborted)return;
  // Do not keep a potentially large error response alive during the retry.
  if(first?.body)await first.body.cancel().catch(()=>undefined);
  await new Promise<void>(finish=>setTimeout(finish,250+Math.floor(Math.random()*250)));
  if(!signal.aborted)return transport(url,request).catch(()=>undefined);
}
