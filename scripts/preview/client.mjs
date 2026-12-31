import {createElement as h} from "react";
import {createRoot} from "react-dom/client";
import {SquircleRoot} from "@/components/squircle-root";
import {Providers} from "@/components/Providers";
import {PublicWorkspace} from "@/app/preview/workspace";
import details from "preview:catalog";

const root=document.querySelector("#fabric1-preview");
createRoot(root).render(h(Providers,{},h(SquircleRoot),h(PublicWorkspace,details)));
