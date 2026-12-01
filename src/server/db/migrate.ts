// Applies drizzle/*.sql. Run with `npm run db:migrate`.
//
// Holds the maintenance advisory lock while migrating, so several instances
// or CI jobs starting together apply each migration once, one after another,
// instead of racing and failing on duplicate keys (#144).
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import {
  lockTimeoutFromEnv,
  maintenanceLock,
  postgresLock,
  withLock,
} from "./advisory-lock.ts";

const { DATABASE_URL, MIGRATION_LOCK_TIMEOUT_MS } = process.env;
if (!DATABASE_URL) {
  console.error("Set DATABASE_URL in .env first.");
  process.exit(1);
}

const migrationsFolder = fileURLToPath(
  new URL("../../../drizzle", import.meta.url),
);
// One connection: the advisory lock belongs to the session that took it.
const connection = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });

try {
  await withLock(
    postgresLock(connection, maintenanceLock),
    () => migrate(drizzle(connection), { migrationsFolder }),
    {
      timeoutMs: lockTimeoutFromEnv(MIGRATION_LOCK_TIMEOUT_MS),
      onWait: () =>
        console.log("Waiting for another migration run to finish..."),
    },
  );
  console.log("Migrations applied.");
} catch (error) {
  console.error("Migration failed:", error);
  process.exitCode = 1;
} finally {
  await connection.end();
}
