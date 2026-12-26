import { describe, expect, it, vi } from "vitest";
import { ScreenReads } from "./screenReads";
import { reuseLeadSession } from "./runtime";
import type {SharedSession} from "../../../server/types";

describe("private screen reads",()=>{
  it("joins an in-flight read and keeps completed data scoped to the account and screen",async()=>{
    const cache=new ScreenReads(), read=vi.fn(async()=>({items:[1]}));
    const first=cache.acquire("user-a","/api/venues?leadClub=a",read);
    const second=cache.acquire("user-a","/api/venues?leadClub=a",read);
    expect(second.result).toBe(first.result);
    expect(await first.result).toEqual({items:[1]});
    expect(read).toHaveBeenCalledTimes(1);
    expect(cache.peek("user-a","/api/venues?leadClub=a")).toEqual({items:[1]});
    expect(cache.peek("user-b","/api/venues?leadClub=a")).toBeUndefined();
    expect(cache.peek("user-a","/api/venues?leadClub=b")).toBeUndefined();
    const fresh=cache.acquire("user-a","/api/venues?leadClub=a",async()=>({items:[2]}));
    expect(cache.peek("user-a","/api/venues?leadClub=a")).toEqual({items:[1]});
    await fresh.result;
    expect(cache.peek("user-a","/api/venues?leadClub=a")).toEqual({items:[2]});
    cache.invalidate(path=>path.startsWith("/api/venues"));
    expect(cache.peek("user-a","/api/venues?leadClub=a")).toBeUndefined();
  });

  it("aborts reads that nobody needs and does not let a canceled read restore old data",async()=>{
    const cache=new ScreenReads();
    let controllerSignal:AbortSignal|undefined, complete:(value:string)=>void=()=>{};
    const lease=cache.acquire("lead","volunteers",signal=>{
      controllerSignal=signal;
      return new Promise<string>(resolve=>{complete=resolve;});
    });
    lease.release();
    await Promise.resolve();
    expect(controllerSignal?.aborted).toBe(true);
    const replacement=cache.acquire("lead","volunteers",async()=>"fresh");
    await replacement.result;
    complete("obsolete result");
    await lease.result;
    expect(cache.peek("lead","volunteers")).toBe("fresh");
    cache.invalidate();
    expect(cache.peek("lead","volunteers")).toBeUndefined();
  });

  it("drops cached data after denied read or expiry",async()=>{
    vi.useFakeTimers();
    try {
      const cache=new ScreenReads();
      await cache.acquire("lead","roles",async()=>["private"]).result;
      await expect(cache.acquire("lead","roles",async()=>{
        throw Object.assign(new Error("Forbidden"),{status:403});
      }).result).rejects.toThrow("Forbidden");
      expect(cache.peek("lead","roles")).toBeUndefined();
      await cache.acquire("lead","roles",async()=>["new"]).result;
      vi.advanceTimersByTime(30_001);
      expect(cache.peek("lead","roles")).toBeUndefined();
    } finally {vi.useRealTimers();}
  });
});

it("reuses authorized lead routes and known posts while retaining deep-link and staff session reads",()=>{
  const session={
    user:{id:"lead"},
    memberships:[{id:"member",userId:"lead",clubId:"club",role:"lead"}],
    state:{events:[{id:"known",details:{clubId:"club"}},{id:"other",details:{clubId:"other"}}]},
  } as SharedSession;
  expect(reuseLeadSession("/club/events","?status=Drafts",session)).toBe(true);
  expect(reuseLeadSession("/club/posts/known/edit","",session)).toBe(true);
  expect(reuseLeadSession("/club/posts/unknown/edit","?newDraft=member",session)).toBe(true);
  expect(reuseLeadSession("/club/posts/unknown/edit","",session)).toBe(false);
  expect(reuseLeadSession("/club/posts/other/edit","",session)).toBe(false);
  expect(reuseLeadSession("/club/posts/known","",session)).toBe(false);
  expect(reuseLeadSession("/club/events","",null)).toBe(false);
  expect(reuseLeadSession("/workflow/queue","",session)).toBe(false);
});
