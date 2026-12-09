import type {WorkflowCommitted} from "../../src/services/workflow/committed";
import type { Account, Env, SharedSession } from "../types";
import type {
  WorkflowCommand,
  WorkflowView,
} from "../../src/services/workflow/engine";
/** Server-constructed port. Browser role/storage/query parameters never select an adapter. */
export interface HotData {
  session(a: Account, p: URLSearchParams): Promise<SharedSession>;
  availability(a: Account, venue: string, date: string): Promise<unknown>;
  register(
    a: Account,
    event: string,
    key: string,
    ack: boolean,
  ): Promise<unknown>;
  cancelRegistration(a: Account, event: string, key: string): Promise<unknown>;
  workflow(
    a: Account,
    c: WorkflowCommand,
    env: Env,
  ): Promise<WorkflowCommitted>;
  hold(
    a: Account,
    input: Record<string, unknown>,
    key: string,
    env: Env,
  ): Promise<unknown>;
  cancelHold(a: Account, id: string, key: string, env: Env): Promise<unknown>;
  workflowRead(
    a: Account,
    env: Env,
    after?: string,
    target?: string,
  ): Promise<WorkflowView>;
  maintain(): Promise<unknown>;
  feed(
    a: Account,
    c?: { createdAt: string; id: string },
    n?: number,
  ): Promise<unknown>;
  clubBookings(
    a: Account,
    club: string,
    key?: string,
    n?: number,
  ): Promise<unknown>;
  queue(a: Account, key?: string, n?: number): Promise<unknown>;
  registrations(
    a: Account,
    event: string,
    order?: number,
    id?: string,
    n?: number,
  ): Promise<unknown>;
  notifications(
    a: Account,
    c?: { createdAt: string; id: string },
    n?: number,
  ): Promise<unknown>;
}
