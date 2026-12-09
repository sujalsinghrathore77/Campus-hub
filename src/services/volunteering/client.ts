import { request, sharedMode } from "../shared/runtime";
import type {
  VolunteerCommand,
  RolePage,
  ApplicantPage,
  VolunteerHub,
} from "./contracts";
const safe = () => {
  if (!sharedMode)
    throw Error("Real volunteering is available only in shared mode.");
};
export const volunteering = {
  roles: (params: Record<string, string> = {}) => {
    safe();
    return request<RolePage>(
      "/api/volunteering/roles?" + new URLSearchParams(params),
    );
  },
  applicants: (roleId: string, cursor = "") => {
    safe();
    return request<ApplicantPage>(
      "/api/volunteering/applicants?" + new URLSearchParams({ roleId, cursor }),
    );
  },
  hub: () => {
    safe();
    return request<VolunteerHub>("/api/volunteering/hub");
  },
  command: async (command: VolunteerCommand) => {
    safe();
    const result = await request<{ roleId: string; status: string }>(
      "/api/volunteering",
      command,
    );
    window.dispatchEvent(new Event("campusevent:volunteer-change"));
    return result;
  },
};
