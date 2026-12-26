import type {Bucket} from "../types";
import {HttpError} from "../http/errors";

const bucket = "campus-hub-posters";
export function supabasePosters(project?: string,key?: string): Bucket | undefined {
  if (!project || !/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(project) ||
      !key || !/^sb_secret_[a-zA-Z0-9_-]+$/.test(key)) return undefined;
  const root = new URL("/storage/v1/object/",project);
  const path = (name: string) => name.split("/").map(encodeURIComponent).join("/");
  async function call(relative: string, request: RequestInit = {}) {
    const headers = new Headers(request.headers);
    headers.set("apikey",key!);
    headers.set("User-Agent","CampusHub-PosterWorker/1.0");
    try {
      return await fetch(new URL(relative,root),{
        // The production compatibility date supports manual redirects. Never forward the key.
        ...request,headers,redirect:"manual",signal:AbortSignal.timeout(15_000),
      });
    } catch (error) {
      console.warn(JSON.stringify({operation:"poster-storage",method:request.method ?? "GET",
        outcome:error instanceof Error && error.name==="TimeoutError" ? "timeout" : "transport"}));
      throw new HttpError(503,"POSTER_STORAGE","Poster storage could not be reached. Try again.");
    }
  }
  function check(response: Response) {
    if (!response.ok) {
      console.warn(JSON.stringify({operation:"poster-storage",upstreamStatus:response.status}));
      throw new HttpError(503,"POSTER_STORAGE","Poster storage is unavailable. Try again.");
    }
  }
  return {
    async put(name,body,options) {
      const mime = (options as {httpMetadata?:{contentType?:string}} | undefined)?.httpMetadata?.contentType;
      check(await call(bucket+"/"+path(name),{method:"POST",
        headers:{"Content-Type":mime ?? "application/octet-stream","x-upsert":"true"},
        body:body instanceof ArrayBuffer ? body : Uint8Array.from(body).buffer,
      }));
    },
    async get(name) {
      const response=await call("authenticated/"+bucket+"/"+path(name));
      if(response.status===404) return null;
      if(response.status===400) {
        const error=await response.json().catch(()=>null);
        if(String(error?.statusCode)==="404") return null;
      }
      check(response);
      return response;
    },
    async delete(name) {
      check(await call(bucket,{method:"DELETE",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({prefixes:[name]}),
      }));
    },
  };
}
