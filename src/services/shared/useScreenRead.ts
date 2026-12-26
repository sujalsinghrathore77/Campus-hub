import { useEffect, useState } from "react";
import { screenReads } from "./screenReads";

export function useScreenRead<T>(
  scope:string, path:string, read:(signal:AbortSignal)=>Promise<T>, changeEvent:string,
) {
  const key=screenReads.key(scope,path);
  const [result,setResult]=useState<{key:string;value?:T;error:string}>();
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    if (!scope) return;
    let active=true;
    let release:(()=>void)|undefined;
    const refresh=(event?:Event)=>{
      if (document.visibilityState==="hidden") return;
      if (event?.type===changeEvent) {
        release?.();
        release=undefined;
        setResult(undefined);
      }
      if (release) return;
      const {result,release:done}=screenReads.acquire(scope,path,read);
      release=done;
      result.then(value=>{
        if(active && release===done) setResult({key,value,error:""});
      }).catch(error=>{
        if(active && release===done)
          setResult(previous=>({key,value:[401,403].includes(error.status) || previous?.key!==key ? undefined : previous.value,error:error.message}));
      }).finally(()=>{
        if(release===done){release=undefined;done();}
      });
    };
    refresh();
    const timer=window.setInterval(refresh,30_000);
    for(const type of [changeEvent,"focus"]) window.addEventListener(type,refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      active=false;
      window.clearInterval(timer);
      release?.();
      release=undefined;
      for(const type of [changeEvent,"focus"]) window.removeEventListener(type,refresh);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[scope,path,read,changeEvent,key,retry]);
  const cached=scope ? screenReads.peek<T>(scope,path) : undefined;
  const current=result?.key===key ? result : undefined;
  const value=current?.value ?? cached;
  return {value,error:current?.error??"",busy:value===undefined && !current?.error,refresh:()=>setRetry(n=>n+1)};
}
