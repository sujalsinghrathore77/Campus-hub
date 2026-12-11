import { localVolunteer } from "./local";
import { request, sharedMode } from "../shared/runtime";
import type {
  VolunteerCommand,
  RolePage,
  ApplicantPage,
  VolunteerHub,
} from "./contracts";
export const volunteering = {
  roles: (params: Record<string, string> = {}) => {
    if (!sharedMode) return Promise.resolve(localVolunteer.roles(params));
    return request<RolePage>(
      "/api/volunteering/roles?" + new URLSearchParams(params),
    );
  },
  applicants: (roleId: string, cursor = "") => {
    if (!sharedMode) return Promise.resolve(localVolunteer.applicants(roleId));
    return request<ApplicantPage>(
      "/api/volunteering/applicants?" + new URLSearchParams({ roleId, cursor }),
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
    window.dispatchEvent(new Event("campusevent:volunteer-change"));
    return result;
  },
};
