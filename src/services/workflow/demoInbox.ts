import type { CommunityState } from "../../data/models";
import { readWorkflow } from "./demoStore";
import { demoActor } from "./client";
import { browserStorage } from "../persistence/browserStorage";
import type { NoticeItem } from "../account/contracts";
import { community } from "../communityService";
export function demoInbox(state: CommunityState): NoticeItem[] {
  const actor = demoActor(),
    workflow = readWorkflow();
  return [
    ...(workflow?.notices ?? [])
      .filter((n) =>
        n.userId
          ? n.userId === actor.id
          : actor.role === "lead" && actor.clubIds.includes(n.clubId),
      )
      .map((n) => ({
        id: "booking:" + n.id,
        title:
          workflow?.requests.find((b) => b.id === n.requestId)?.eventName ??
          "Booking update",
        text: n.message,
        createdAt: n.createdAt,
        read: !!browserStorage.getItem("booking-read:" + actor.id + ":" + n.id),
        href: "/workflow/requests/" + n.requestId,
      })),
    ...state.notifications
      .filter((n) => n.userId === actor.id)
      .map((n) => ({
        ...n,
        id: "event:" + n.id,
        href: "/events/" + n.eventId,
      })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export async function readDemoNotice(id: string) {
  if (id.startsWith("event:")) return community.readNotification(id.slice(6));
  browserStorage.setItem(
    "booking-read:" + demoActor().id + ":" + id.slice(8),
    "1",
  );
  window.dispatchEvent(new Event("campusevent:workflow-change"));
}
