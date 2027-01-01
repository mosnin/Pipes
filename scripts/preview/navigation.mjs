export function navigate(path){
  if(typeof path!=="string"||!/^\/(?!\/)/.test(path))throw Error("Choose a sample screen.");
  location.hash=path;
}
const router={push:navigate,replace:navigate};
export function useRouter(){return router;}
export function usePathname(){return location.hash.slice(1).split("?")[0]||"/studio";}
export function useSearchParams(){return new URLSearchParams(location.hash.split("?")[1]);}
