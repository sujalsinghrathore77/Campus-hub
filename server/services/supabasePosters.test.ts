import {afterEach,expect,it,vi} from "vitest";
import {supabasePosters} from "./supabasePosters";

afterEach(()=>vi.unstubAllGlobals());

it("uses only the configured Supabase host and authenticated private object endpoints",async()=>{
  const send=vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({Key:"stored"}))
    .mockResolvedValueOnce(new Response(new Uint8Array([1,2,3])))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch",send);
  const secret="sb_secret_test_fixture";
  const storage=supabasePosters("https://example.supabase.co",secret)!;
  const name="ait/club/poster";
  await storage.put(name,new Uint8Array([1,2,3]),{httpMetadata:{contentType:"image/png"}});
  expect(new Uint8Array(await (await storage.get(name))!.arrayBuffer())).toEqual(new Uint8Array([1,2,3]));
  await storage.delete(name);
  expect(send.mock.calls.map(([url,options])=>[String(url),options?.method??"GET"])).toEqual([
    ["https://example.supabase.co/storage/v1/object/campus-hub-posters/"+name,"POST"],
    ["https://example.supabase.co/storage/v1/object/authenticated/campus-hub-posters/"+name,"GET"],
    ["https://example.supabase.co/storage/v1/object/campus-hub-posters","DELETE"],
  ]);
  for(const [,options] of send.mock.calls) {
    expect(new Headers(options?.headers).get("apikey")).toBe(secret);
    expect(options?.redirect).toBe("manual");
    expect(new Headers(options?.headers).get("User-Agent")).toBe("CampusHub-PosterWorker/1.0");
  }
});

it("ignores unsafe config, treats missing objects as absent, and keeps provider errors private",async()=>{
  expect(supabasePosters("https://example.supabase.co.evil.example","sb_secret_fixture")).toBeUndefined();
  expect(supabasePosters("https://example.supabase.co","sb_publishable_fixture")).toBeUndefined();
  vi.stubGlobal("fetch",vi.fn()
    .mockResolvedValueOnce(Response.json({statusCode:"404"},{status:400}))
    .mockResolvedValueOnce(Response.json({error:"private provider diagnostic"},{status:403})));
  const storage=supabasePosters("https://example.supabase.co","sb_secret_fixture")!;
  await expect(storage.get("missing")).resolves.toBeNull();
  await expect(storage.get("private")).rejects.toMatchObject({status:503,message:"Poster storage is unavailable. Try again."});
});
