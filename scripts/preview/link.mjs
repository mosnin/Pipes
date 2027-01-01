import {createElement as h} from "react";
export default function Link({href,...options}){
  if(typeof href!=="string"||!/^\/(?!\/)/.test(href))throw Error("Choose a sample screen.");
  const {prefetch,scroll,replace,onNavigate,shallow,locale,...attrs}=options;
  // A preview link must stay inside the hash router, including when opened
  // in another tab. Client-side routing options are never HTML attributes.
  return h("a",{...attrs,href:"#"+href});
}
