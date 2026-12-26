import { localVolunteer } from "./local";
import { useCallback } from "react";
import { readScope, request, sharedMode } from "../shared/runtime";
import { screenReads } from "../shared/screenReads";
import { useScreenRead } from "../shared/useScreenRead";
import type {
  VolunteerCommand,
  RolePage,
  ApplicantPage,
  VolunteerHub,
} from "./contracts";
const roleRoute="/api/volunteering/roles?";
export function useLeadVolunteerRoles(clubId:string,enabled=true) {
  const path=roleRoute+new URLSearchParams({manage:"1",clubId});
  const read=useCallback((signal:AbortSignal)=>request<RolePage>(path,undefined,false,
    AbortSignal.any([signal,AbortSignal.timeout(10_000)])),[path]);
  return useScreenRead(enabled && sharedMode ? readScope() : "",path,read,"campusevent:volunteer-change");
}
export const volunteering = {
  roles: (params: Record<string, string> = {}) => {
    if (!sharedMode) return Promise.resolve(localVolunteer.roles(params));
    return request<RolePage>(
      roleRoute + new URLSearchParams(params),undefined,false,
      params.manage==="1" ? AbortSignal.timeout(10_000) : undefined,
    );
  },
  applicants: (roleId: string, cursor = "") => {
    if (!sharedMode) return Promise.resolve(localVolunteer.applicants(roleId));
    return request<ApplicantPage>(
      "/api/volunteering/applicants?" + new URLSearchParams({ roleId, cursor }),undefined,false,AbortSignal.timeout(10_000),
    );
  },
  hub: () => {
    if (!sharedMode) return Promise.resolve(localVolunteer.hub());
    return request<VolunteerHub>("/api/volunteering/hub");
  },
  command: async (command: VolunteerCommand) => {
    const result = !sharedMode
      ? await localVolunteer.command(command)
      : await request<{ roleId: string; status: string }>(
          "/api/volunteering",
          command,
        );
    if(sharedMode)screenReads.invalidate(path=>path.startsWith(roleRoute));
    window.dispatchEvent(new Event("campusevent:volunteer-change"));
    return result;
  },
};
