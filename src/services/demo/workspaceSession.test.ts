import { describe, it, expect, vi } from "vitest";
import { DemoWorkspaceService, DEMO_SESSION_KEY, simulatedRoles, decodeDemoSession } from "./workspaceSession";
import { CommunityService } from "../communityService";
import { COMMUNITY_KEY } from "../persistence/communityStorage";
import { STORAGE_KEY } from "../persistence/legacyStorage";
function setup(enabled = true) {
  const data = new Map<string,string>();
  const storage = { getItem: (k:string) => data.get(k) ?? null, setItem: (k:string,v:string) => {data.set(k,v);} };
  const changed = vi.fn();
  return {data, storage, changed, service: new DemoWorkspaceService(storage, enabled, changed)};
}
describe("isolated simulated session", () => {
  it("opens every listed role and persists selection across service recreation", () => {
    const {service, storage} = setup();
    for(const role of simulatedRoles) {
      service.select(role.id);
      expect(new DemoWorkspaceService(storage,true).read().role).toBe(role.id);
    }
  });
  it("preserves student actions and holds byte-for-byte through all role switches", () => {
    const {data,service,storage} = setup();
    const student = new CommunityService(storage);
    // Use the normal service to create a real local saved action.
    student.setSaved("techfest",true);
    const before = data.get(COMMUNITY_KEY);
    data.set(STORAGE_KEY, '{"bookings":[{"id":"existing"}]}');
    for(const role of simulatedRoles) service.select(role.id);
    service.select("student");
    expect(student.currentUser().id).toBe("student-asha");
    expect(data.get(COMMUNITY_KEY)).toBe(before);
    expect(data.get(STORAGE_KEY)).toBe('{"bookings":[{"id":"existing"}]}');
  });
  it("restores the original student identity and uses existing lead/member affiliations", () => {
    const {data,service,storage} = setup();
    data.set(DEMO_SESSION_KEY,"student-ravi");
    service.select("lead");
    expect(new CommunityService(storage).leadMemberships().map(m=>m.clubId)).toEqual(["ieee"]);
    service.select("student");
    expect(new CommunityService(storage).currentUser().id).toBe("student-ravi");
    service.select("member");
    expect(service.affiliations()[0].clubName).toBe("IEEE Student Branch");
    expect(new CommunityService(storage).leadMemberships()).toEqual([]);
  });
  it("refuses shared-mode reads and switches before touching storage", () => {
    const {service,data,changed} = setup(false);
    expect(()=>service.select("super-admin")).toThrow(/only in the local demo/);
    expect(()=>service.read()).toThrow(/only in the local demo/);
    expect(data.size).toBe(0);
    expect(changed).not.toHaveBeenCalled();
  });
  it("retains the old session and reports a failed atomic write without notifying", () => {
    const {service,data,storage,changed}=setup();
    service.select("student"); const before=data.get(DEMO_SESSION_KEY);changed.mockClear();
    storage.setItem=()=>{throw Error("quota");};
    expect(()=>service.select("lead")).toThrow(/Could not save/);
    expect(data.get(DEMO_SESSION_KEY)).toBe(before);
    expect(changed).not.toHaveBeenCalled();
  });
  it("refuses corrupt and forged envelopes without resetting records", () => {
    for(const raw of ['{broken', '{"version":1,"role":"super-admin","userId":"lead-ieee","studentId":"student-asha"}']) expect(()=>decodeDemoSession(raw)).toThrow(/could not be read/);
    expect(decodeDemoSession("student-asha").role).toBe("student");
    const {service}=setup();
    expect(()=>service.select("administrator" as never)).toThrow(/listed/);
  });
});
