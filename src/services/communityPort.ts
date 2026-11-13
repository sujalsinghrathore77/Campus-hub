import type { CommunityState, DemoUser, EventPost } from "../data/models";
/** Feature operations receive checked aggregate access, never a storage handle. */
export interface CommunityPort {
  read(): CommunityState;
  mutate<T>(operation: (state: CommunityState) => T): T;
  currentUser(): DemoUser;
  users(): DemoUser[];
  stamp(): string;
  now(): number;
  assertPublic(state: CommunityState, eventId: string): EventPost;
  managed(state: CommunityState, eventId: string): EventPost;
  touch(event: EventPost): void;
  requireText(text: string, min: number, max: number, label: string): void;
}
