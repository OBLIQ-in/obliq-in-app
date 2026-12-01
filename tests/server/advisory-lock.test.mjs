import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LockTimeoutError,
  lockTimeoutFromEnv,
  withLock,
} from "../../src/server/db/advisory-lock.ts";

// A lock that is busy for the first `busyFor` attempts, with a fake clock.
function fakeLock(busyFor = 0) {
  const calls = [];
  let attempts = 0;
  return {
    calls,
    lock: {
      async tryAcquire() {
        calls.push("try");
        return attempts++ >= busyFor;
      },
      async release() {
        calls.push("release");
      },
    },
  };
}

function fakeClock() {
  let time = 0;
  const sleeps = [];
  return {
    sleeps,
    now: () => time,
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
    },
  };
}

test("runs the task while holding the lock, then releases it", async () => {
  const { lock, calls } = fakeLock();
  const result = await withLock(lock, async () => {
    calls.push("task");
    return 42;
  });
  assert.equal(result, 42);
  assert.deepEqual(calls, ["try", "task", "release"]);
});

test("waits with exponential backoff while another process holds the lock", async () => {
  const { lock, calls } = fakeLock(6);
  const clock = fakeClock();
  let waits = 0;
  await withLock(lock, async () => calls.push("task"), {
    ...clock,
    initialDelayMs: 100,
    maxDelayMs: 1_000,
    onWait: () => waits++,
  });
  assert.deepEqual(clock.sleeps, [100, 200, 400, 800, 1_000, 1_000]);
  assert.equal(waits, 1, "onWait is reported once, not on every retry");
  assert.deepEqual(calls.slice(-2), ["task", "release"]);
});

test("gives up after the timeout without running the task or releasing", async () => {
  const { lock, calls } = fakeLock(Infinity);
  const clock = fakeClock();
  let ran = false;
  await assert.rejects(
    withLock(lock, async () => (ran = true), { ...clock, timeoutMs: 1_000 }),
    LockTimeoutError,
  );
  assert.equal(ran, false);
  assert.ok(!calls.includes("release"), "never release a lock we don't hold");
  assert.ok(clock.now() <= 1_000, "never sleeps past the deadline");
});

test("releases the lock when the task throws and keeps the task's error", async () => {
  const { lock, calls } = fakeLock();
  await assert.rejects(
    withLock(lock, async () => {
      throw new Error("syntax error at or near");
    }),
    /syntax error/,
  );
  assert.deepEqual(calls, ["try", "release"]);
});

test("a failed release does not hide the task's result or error", async (t) => {
  t.mock.method(console, "error", () => {});
  const lock = {
    tryAcquire: async () => true,
    release: async () => {
      throw new Error("connection closed");
    },
  };
  assert.equal(await withLock(lock, async () => "done"), "done");
  await assert.rejects(
    withLock(lock, async () => {
      throw new Error("migration failed");
    }),
    /migration failed/,
  );
});

test("lock timeout comes from a positive whole number of milliseconds", () => {
  assert.equal(lockTimeoutFromEnv("30000"), 30_000);
  for (const value of [undefined, "", "0", "-5", "1.5", "soon"])
    assert.equal(lockTimeoutFromEnv(value), undefined);
});
