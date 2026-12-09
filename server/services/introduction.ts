import type { Account, Database } from "../types";
import {loadScope} from "../data/targeted/scope";
import { CommunityService } from "../../src/services/communityService";
import { HttpError } from "../http/errors";
export async function introduction(db: Database, account: Account, id: string) {
  const snapshot = await loadScope(db,account,{operation:'introduction',connectionId:id}),
    key = "server";
  const service = new CommunityService(
    {
      getItem: (name) =>
        name === `${key}:user` ? account.id : JSON.stringify(snapshot.state),
      setItem: () => {
        throw new Error("Read only");
      },
    },
    key,
    Date.now,
    () => {},
    snapshot.directory,
  );
  try {
    const result = service
      .connectionDetails(id)
      .replace(" · sample user.", ".")
      .replace("in this demo", "here");
    return { result };
  } catch (e) {
    throw new HttpError(403, "PERMISSION", (e as Error).message);
  }
}
