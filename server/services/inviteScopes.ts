import type {Database} from "../types";
import {readCollegeProfile} from "./adminProfile";

const labelKey=(value:string)=>value.trim().toLowerCase().replace(/\band\b/g,"&").replace(/\s+/g," ");
const iseName="Information Science & Engineering";
export function departmentScopeNames(college:string,scopes:string[]) {
  return college==="acharya-institute-of-technology" && scopes.includes("ISE")
    ? [...scopes,iseName,"Information Science and Engineering"] : scopes;
}

export async function inviteScopes(db:Database,college:string) {
  const [{profile},resources]=await Promise.all([
    readCollegeProfile(db,college),
    db.prepare(`SELECT v.id,v.name,json_extract(v.data,'$.department') department FROM venue_resources v
      LEFT JOIN admin_resources r ON r.college_id=v.college_id AND r.venue_id=v.id
      WHERE v.college_id=? AND COALESCE(r.archived,0)=0 ORDER BY v.name,v.id`)
      .bind(college).all<{id:string;name:string;department:string|null}>(),
  ]);
  const departments=new Map<string,{id:string;label:string}>();
  for (const {department} of resources.results) {
    if (!department?.trim() || labelKey(department)==="unassigned") continue;
    departments.set(labelKey(department),{id:department,label:department});
  }
  // AIT's admissions name and its existing booking scope identify the same department.
  const ise=college==="acharya-institute-of-technology" ? departments.get("ise") : undefined;
  if(ise) ise.label=ise.id+" · "+iseName;
  for(const department of profile.departments) {
    const key=labelKey(department);
    if (ise && key===labelKey(iseName)) continue;
    if(!departments.has(key)) departments.set(key,{id:department,label:department});
  }
  return {departments:[...departments.values()].sort((a,b)=>a.label.localeCompare(b.label)),
    venues:resources.results.map(({id,name})=>({id,label:name}))};
}

export async function resolveDepartmentScope(db:Database,college:string,scope:string) {
  const {departments}=await inviteScopes(db,college);
  const key=labelKey(scope);
  return departments.find(choice=>labelKey(choice.id)===key || labelKey(choice.label)===key ||
    (college==="acharya-institute-of-technology" && labelKey(choice.id)==="ise" && key===labelKey(iseName)))?.id;
}
