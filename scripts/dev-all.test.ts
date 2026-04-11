import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import {
  type DevAllCommand,
  normalizeExitCode,
  startDevAll,
} from "./dev-all";

class FakeChild extends EventEmitter {
  constructor(readonly pid: number) {
    super();
  }
}

const TEST_COMMANDS: readonly DevAllCommand[] = [
  {
    name: "dev",
    command: "pnpm",
    args: ["dev"],
  },
  {
    name: "queue:worker",
    command: "pnpm",
    args: ["queue:worker"],
  },
];

const QUIET_LOGGER = {
  error() {},
  log() {},
};

test("startDevAll stops the sibling process group when one child exits unexpectedly", async () => {
  const children = [new FakeChild(101), new FakeChild(202)];
  const stopCalls: Array<{ pid: number; signal: NodeJS.Signals }> = [];
  let spawnIndex = 0;

  const supervisor = startDevAll({
    commands: TEST_COMMANDS,
    forceKillAfterMs: 1_000,
    installSignalHandlers: false,
    logger: QUIET_LOGGER,
    spawnChild: () => children[spawnIndex++]!,
    stopProcessGroup: (pid, signal) => {
      stopCalls.push({ pid, signal });
    },
  });

  children[0].emit("exit", 1, null);
  children[1].emit("exit", null, "SIGTERM");

  assert.equal(await supervisor.result, 1);
  assert.deepEqual(stopCalls, [{ pid: 202, signal: "SIGTERM" }]);
});

test("startDevAll stops both process groups when the supervisor is interrupted", async () => {
  const children = [new FakeChild(303), new FakeChild(404)];
  const stopCalls: Array<{ pid: number; signal: NodeJS.Signals }> = [];
  let spawnIndex = 0;

  const supervisor = startDevAll({
    commands: TEST_COMMANDS,
    forceKillAfterMs: 1_000,
    installSignalHandlers: false,
    logger: QUIET_LOGGER,
    spawnChild: () => children[spawnIndex++]!,
    stopProcessGroup: (pid, signal) => {
      stopCalls.push({ pid, signal });
    },
  });

  supervisor.stop("SIGINT");
  children[0].emit("exit", null, "SIGINT");
  children[1].emit("exit", null, "SIGINT");

  assert.equal(await supervisor.result, 130);
  assert.deepEqual(stopCalls, [
    { pid: 303, signal: "SIGINT" },
    { pid: 404, signal: "SIGINT" },
  ]);
  assert.equal(normalizeExitCode(null, "SIGINT"), 130);
});
