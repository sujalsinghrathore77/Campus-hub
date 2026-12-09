import {finalizeDeletedAccounts} from "../jobs/accountFinalization";
import { connectPostgres } from "../data/postgres/connection";
import { PostgresRepository } from "../data/postgres/repository";
// Internal process only. Schedule on the trusted host; no public browser endpoint.
const runtime = await connectPostgres(process.env);
try {
  await finalizeDeletedAccounts(runtime.DB);
  const repo = new PostgresRepository(runtime.DB);
  await repo.maintenance(100, 1000);
  await repo.drainOutbox(100, 1000);
} finally {
  await runtime.close();
}
