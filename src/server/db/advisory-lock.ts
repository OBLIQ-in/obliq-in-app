// Serializes database maintenance (migrations, seeding) across processes with
// a Postgres advisory lock, so two deploys or CI jobs booting at once can't
// apply the same migration twice (#144).
//
// No "server-only" import: this runs from plain Node scripts as well.
import type { Sql } from "postgres";

// Migrations and seeding share one lock, so a seed never runs against a
// half-migrated schema.
export const maintenanceLock = "obliq_migration_lock";

export type AdvisoryLock = {
  tryAcquire(): Promise<boolean>;
  release(): Promise<void>;
};

// A session-level advisory lock. It belongs to the connection that took it,
// so `sql` must be a single-connection client (`max: 1`). If the process dies,
// Postgres drops the lock with the connection.
export function postgresLock(sql: Sql, name: string): AdvisoryLock {
  return {
    async tryAcquire() {
      const [row] = await sql<{ locked: boolean }[]>`
        select pg_try_advisory_lock(hashtext(${name})) as locked`;
      return row.locked;
    },
    async release() {
      await sql`select pg_advisory_unlock(hashtext(${name}))`;
    },
  };
}

export class LockTimeoutError extends Error {}

type WaitOptions = {
  // Give up after this long without the lock. Migrations hold it while they
  // run, so this is how long a slow migration elsewhere may take.
  timeoutMs?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  // Called once, the first time the lock is busy.
  onWait?: () => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

// Runs `task` while holding `lock`. Retries with exponential backoff while
// another process holds it, and throws LockTimeoutError without running
// `task` if the wait exceeds `timeoutMs`. The lock is always released, even
// when `task` throws.
export async function withLock<T>(
  lock: AdvisoryLock,
  task: () => Promise<T>,
  {
    timeoutMs = 120_000,
    initialDelayMs = 100,
    maxDelayMs = 2_000,
    onWait,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
  }: WaitOptions = {},
): Promise<T> {
  const deadline = now() + timeoutMs;
  let delay = initialDelayMs;
  while (!(await lock.tryAcquire())) {
    if (delay === initialDelayMs) onWait?.();
    const remaining = deadline - now();
    if (remaining <= 0)
      throw new LockTimeoutError(
        `Another process held the database maintenance lock for over ${timeoutMs} ms.`,
      );
    await sleep(Math.min(delay, remaining));
    delay = Math.min(delay * 2, maxDelayMs);
  }
  try {
    return await task();
  } finally {
    // A failed unlock must not hide the task's own error. The lock is freed
    // anyway when the connection closes.
    await lock.release().catch((error: unknown) => {
      console.error("Could not release the maintenance lock:", error);
    });
  }
}

export function lockTimeoutFromEnv(value: string | undefined) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}
