import {blankInput} from "../../data/communityFixtures";
import type {PostInput} from "../../data/models";
/** Best-effort per-tab recovery. The form is authoritative until a service save succeeds. */
export function readEditorRecovery(key:string,enabled:boolean,storage?:Pick<Storage,"getItem">):PostInput|null {
  if(!enabled)return null;
  try {
    const value=JSON.parse((storage ?? globalThis.sessionStorage).getItem(key)||"null");
    if(!value||typeof value!=="object")return null;
    return Object.fromEntries(Object.entries(blankInput()).map(([name,fallback])=>[name,name in value&&(typeof value[name]===typeof fallback||fallback===null)?value[name]:fallback])) as unknown as PostInput;
  }catch{return null;}
}
export function keepEditorRecovery(key:string,values:PostInput,dirty:boolean,enabled:boolean,storage?:Pick<Storage,"setItem"|"removeItem">) {
  if(!enabled)return;
  try{const target=storage ?? globalThis.sessionStorage;if(dirty)target.setItem(key,JSON.stringify(values));else target.removeItem(key);}
  catch{/* Recovery failure never clears the open form or pretends a server save succeeded. */}
}
