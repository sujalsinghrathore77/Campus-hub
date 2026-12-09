import { afterEach, expect, it, vi } from "vitest";
import { ApiError, acknowledge, request } from "./runtime";
afterEach(() => vi.unstubAllGlobals());
it("preserves the retry key after an uncertain network outcome", async () => {
  const keys: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_path: string, init: RequestInit) => {
      keys.push(new Headers(init.headers).get("Idempotency-Key")!);
      if (keys.length === 1) throw new Error("Network lost after submission");
      return Response.json({ ok: true });
    }),
  );
  const body = { operation: "test-uncertain", args: [] };
  await expect(request("/api/mutations", body)).rejects.toThrow(
    /input is kept/,
  );
  await request("/api/mutations", body);
  expect(keys[1]).toBe(keys[0]);
});
it("turns an HTML authentication gate into recoverable session state", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response("<h1>Sign in required</h1>", {
          status: 401,
          headers: { "Content-Type": "text/html" },
        }),
    ),
  );
  try {
    await request("/api/session");
    throw new Error("Expected an authentication failure");
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).status).toBe(401);
    expect((e as Error).message).toMatch(/Sign in again/);
  }
});
it("retains a committed write key until its refresh is acknowledged, then starts a new intent", async () => {
  const keys: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_path: string, init: RequestInit) => {
      keys.push(new Headers(init.headers).get("Idempotency-Key")!);
      return Response.json({ ok: true });
    }),
  );
  const body = { operation: "test-refresh", args: [] };
  await request("/api/mutations", body, true);
  await request("/api/mutations", body, true);
  expect(keys[1]).toBe(keys[0]);
  acknowledge("/api/mutations", body);
  await request("/api/mutations", body);
  expect(keys[2]).not.toBe(keys[1]);
});
it('coalesces double-clicks and retries only busy responses using one original key',async()=>{
 vi.useFakeTimers();const keys:string[]=[];
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>{keys.push(new Headers(init.headers).get('Idempotency-Key')!);return keys.length<3?Response.json({error:{code:'UNAVAILABLE',message:'Busy'}},{status:503,headers:{'Retry-After':'0'}}):Response.json({ok:true});}));
 const a=request('/api/retry-test',{intent:'once'}),b=request('/api/retry-test',{intent:'once'});
 expect(a).toBe(b);await vi.runAllTimersAsync();await expect(a).resolves.toEqual({ok:true});expect(keys).toHaveLength(3);expect(new Set(keys).size).toBe(1);vi.useRealTimers();
});
it('ends repeated overload after four attempts and keeps the key for manual recovery',async()=>{
 vi.useFakeTimers();const keys:string[]=[];let recover=false;
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>{keys.push(new Headers(init.headers).get('Idempotency-Key')!);return recover?Response.json({ok:true}):Response.json({error:{code:'UNAVAILABLE',message:'Busy'}},{status:503,headers:{'Retry-After':'0'}});}));
 const failure=expect(request('/api/retry-limit',{intent:'bounded'})).rejects.toThrow(/still busy/);
 await vi.runAllTimersAsync();await failure;expect(keys).toHaveLength(4);recover=true;await request('/api/retry-limit',{intent:'bounded'});expect(new Set(keys).size).toBe(1);vi.useRealTimers();
});
