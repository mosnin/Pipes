import {createElement as h} from "react";
import {createRoot} from "react-dom/client";
import {SquircleRoot} from "@/components/squircle-root";
import {Providers} from "@/components/Providers";
import {PublicWorkspace} from "@/app/preview/workspace";

// The catalog contains public tool descriptors only. Load it once on the
// first route that needs it. React must receive the same promise on retry.
let catalog;
function loadCatalog(){
  return catalog??=import("preview:catalog").then(m=>m.default);
}

const root=document.querySelector("#fabric1-preview");
createRoot(root).render(h(Providers,{},h(SquircleRoot),h(PublicWorkspace,{loadCatalog})));
