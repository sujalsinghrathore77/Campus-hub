import { request } from "../shared/runtime";
import type {
  AccountProfile,
  NoticePage,
  AdminPage,
  AdminCommand,
  DeletionResult,
} from "./contracts";
export const accountClient = {
  audit: (cursor = "") =>
    request<{
      items: {
        id: string;
        actor: string;
        operation: string;
        reason: string;
        createdAt: string;
      }[];
      nextCursor: string | null;
    }>("/api/admin/audit?" + new URLSearchParams(cursor ? { cursor } : {})),
  profile: () => request<AccountProfile>("/api/account/profile"),
  notices: (cursor = "") =>
    request<NoticePage>(
      "/api/account/notifications?" +
        new URLSearchParams(cursor ? { cursor } : {}),
    ),
  readNotice: (id: string) =>
    request<{ read: true }>("/api/account/read-notice", { id }),
  admin: (q: Record<string, string> = {}) =>
    request<AdminPage>("/api/admin?" + new URLSearchParams(q)),
  saveAdmin: (command: AdminCommand) =>
    request<{ id: string; status: string; revision: number }>(
      "/api/admin",
      command,
    ),
  delete: () =>
    request<DeletionResult>("/api/account/delete", { confirm: "delete" }),
  signInOptions: () =>
    request<{ ready: boolean; path: string; synthetic?: boolean; production?: boolean }>(
      "/api/auth/options",
    ),
};
export function intendedDestination(raw: string | null) {
  if (
    !raw ||
    !raw.startsWith("/") ||
    raw.startsWith("//") ||
    raw.includes("\\") ||
    /^\/(signin-with|signout-with|callback|sign-in)/.test(raw)
  )
    return "/home";
  return raw;
}
