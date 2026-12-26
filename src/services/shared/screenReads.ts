/** Private, short-lived screen data. A cached read never authorizes a mutation. */
export class ScreenReads {
  private values = new Map<string, {value:unknown; expires:number}>();
  private flights = new Map<string,{controller:AbortController; users:number; result:Promise<unknown>}>();

  key(scope:string, path:string) {return JSON.stringify([scope,path]);}

  peek<T>(scope:string, path:string) {
    const key=this.key(scope,path), entry=this.values.get(key);
    if (!entry || entry.expires<=Date.now()) {
      this.values.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  acquire<T>(scope:string,path:string,read:(signal:AbortSignal)=>Promise<T>,remember=true) {
    const key=this.key(scope,path);
    let flight=this.flights.get(key);
    if (!flight) {
      const controller=new AbortController();
      const result=read(controller.signal).then(value=>{
        if (!controller.signal.aborted && remember) {
          this.values.delete(key);
          if (this.values.size>=24) this.values.delete(this.values.keys().next().value!);
          this.values.set(key,{value,expires:Date.now()+30_000});
        }
        return value;
      }).catch(error=>{
        if ([401,403].includes((error as {status?:number}).status??0)) this.values.delete(key);
        throw error;
      }).finally(()=>{
        if (this.flights.get(key)?.controller===controller) this.flights.delete(key);
      });
      flight={controller,users:0,result};
      this.flights.set(key,flight);
    }
    flight.users++;
    const current=flight;
    return {result:current.result as Promise<T>,release:()=>{
      current.users--;
      queueMicrotask(()=>{
        if (!current.users && this.flights.get(key)===current) {
          this.flights.delete(key);
          current.controller.abort();
        }
      });
    }};
  }

  invalidate(select:(path:string)=>boolean=()=>true) {
    for (const key of new Set([...this.values.keys(),...this.flights.keys()])) {
      if (!select(JSON.parse(key)[1])) continue;
      this.values.delete(key);
      const flight=this.flights.get(key);
      this.flights.delete(key);
      flight?.controller.abort();
    }
  }
}
export const screenReads = new ScreenReads();
export const coordinatorChangeSignal = "campus:club-coordinator-changed";
if (typeof window !== "undefined") {
  window.addEventListener("storage", event => {
    if (event.key === coordinatorChangeSignal) screenReads.invalidate(path=>path==="/api/workflow");
  });
}
