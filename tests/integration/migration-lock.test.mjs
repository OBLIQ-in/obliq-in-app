import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import postgres from "postgres";
import {
  LockTimeoutError,
  maintenanceLock,
  postgresLock,
  withLock,
} from "../../src/server/db/advisory-lock.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) {
  throw new Error(
    "Set TEST_DATABASE_URL to a dedicated database whose name ends in _test",
  );
}

// Each run gets its own empty database, so the race starts from nothing and
// can't disturb the other integration tests sharing TEST_DATABASE_URL.
const name = `obliq_lock_${randomBytes(4).toString("hex")}_test`;
const admin = postgres(url, { max: 1, onnotice: () => {} });
const target = Object.assign(new URL(url), { pathname: `/${name}` }).href;
const migrateScript = fileURLToPath(
  new URL("../../src/server/db/migrate.ts", import.meta.url),
);

before(async () => {
  await admin.unsafe(`create database "${name}"`);
});

after(async () => {
  await admin.unsafe(`drop database if exists "${name}" with (force)`);
  await admin.end();
});

function runMigrate() {
  const child = spawn(process.execPath, [migrateScript], {
    env: { ...process.env, DATABASE_URL: target },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  return once(child, "exit").then(([code]) => ({ code, output }));
}

test("parallel migration runs on an empty database apply each migration once", async () => {
  const runs = await Promise.all(Array.from({ length: 4 }, runMigrate));
  for (const run of runs) assert.equal(run.code, 0, run.output);
  assert.ok(
    runs.some((run) => run.output.includes("Waiting for another migration")),
    "at least one run should have waited for the lock",
  );
  const journal = JSON.parse(
    await readFile(
      new URL("../../drizzle/meta/_journal.json", import.meta.url),
      "utf8",
    ),
  );
  const db = postgres(target, { max: 1 });
  try {
    const [{ count }] =
      await db`select count(*)::int as count from drizzle.__drizzle_migrations`;
    assert.equal(count, journal.entries.length);
  } finally {
    await db.end();
  }
});

test("the lock is released when the task fails, and a busy lock times out", async () => {
  const first = postgres(target, { max: 1 });
  const second = postgres(target, { max: 1 });
  try {
    await assert.rejects(
      withLock(postgresLock(first, maintenanceLock), async () => {
        await first`select * from no_such_table`;
      }),
      /no_such_table/,
    );
    // Another session can take it straight away.
    assert.equal(
      await withLock(postgresLock(second, maintenanceLock), async () => "ok", {
        timeoutMs: 1,
      }),
      "ok",
    );

    // While one session holds it, another gives up after its timeout.
    const holder = postgresLock(first, maintenanceLock);
    assert.equal(await holder.tryAcquire(), true);
    let ran = false;
    await assert.rejects(
      withLock(
        postgresLock(second, maintenanceLock),
        async () => (ran = true),
        {
          timeoutMs: 300,
          initialDelayMs: 50,
        },
      ),
      LockTimeoutError,
    );
    assert.equal(ran, false);
    await holder.release();
  } finally {
    await first.end();
    await second.end();
  }
});
