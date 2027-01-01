import {createElement as h,lazy,Suspense} from "react";
export default function dynamic(load,options){
  const Page=lazy(()=>load().then(view=>({default:view.default??view})));
  return function PreviewView(props){
    return h(Suspense,{fallback:options?.loading?h(options.loading):null},h(Page,props));
  };
}
