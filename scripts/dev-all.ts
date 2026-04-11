import { spawn, type ChildProcess } from "node:child_process";
import { pathToFileURL } from "node:url";

const DEFAULT_FORCE_KILL_AFTER_MS = 5_000;

export type DevAllCommand = {
  name: string;
  command: string;
  args: readonly string[];
};

type Logger = Pick<Console, "error" | "log">;

type ChildLike = {
  pid?: ChildProcess["pid"];
  once(event: "error", listener: (error: Error) => void): ChildLike;
  once(
    event: "exit",
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): ChildLike;
};
type SpawnChild = (command: DevAllCommand) => ChildLike;
type StopProcessGroup = (pid: number, signal: NodeJS.Signals) => void;

type StartDevAllOptions = {
  commands?: readonly DevAllCommand[];
  forceKillAfterMs?: number;
  installSignalHandlers?: boolean;
  logger?: Logger;
  spawnChild?: SpawnChild;
  stopProcessGroup?: StopProcessGroup;
};

export type DevAllSupervisor = {
  result: Promise<number>;
  stop: (signal?: NodeJS.Signals) => void;
};

function getPnpmCommand() {
  return process.platform === "win32" ? "pnpm.cmd" : "pnpm";
}

function buildDefaultCommands(): readonly DevAllCommand[] {
  const pnpm = getPnpmCommand();

  return [
    {
      name: "dev",
      command: pnpm,
      args: ["dev"],
    },
    {
      name: "queue:worker",
      command: pnpm,
      args: ["queue:worker"],
    },
  ];
}

export function normalizeExitCode(code: number | null, signal: NodeJS.Signals | null) {
  if (typeof code === "number") {
    return code;
  }

  if (signal === "SIGINT") {
    return 130;
  }

  if (signal === "SIGTERM") {
    return 143;
  }

  return 1;
}

function isIgnorableKillError(error: unknown) {
  return (
    error instanceof Error &&
    "code" in error &&
    ((error as NodeJS.ErrnoException).code === "ESRCH" ||
      (error as NodeJS.ErrnoException).code === "EINVAL")
  );
}

export function stopProcessTree(pid: number, signal: NodeJS.Signals) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return;
  }

  try {
    process.kill(-pid, signal);
    return;
  } catch (error) {
    if (!isIgnorableKillError(error)) {
      throw error;
    }
  }

  try {
    process.kill(pid, signal);
  } catch (error) {
    if (!isIgnorableKillError(error)) {
      throw error;
    }
  }
}

export function spawnDevAllChild(command: DevAllCommand): ChildLike {
  return spawn(command.command, [...command.args], {
    cwd: process.cwd(),
    detached: process.platform !== "win32",
    env: process.env,
    stdio: "inherit",
  });
}

export function startDevAll(options: StartDevAllOptions = {}): DevAllSupervisor {
  const commands = [...(options.commands ?? buildDefaultCommands())];
  const forceKillAfterMs = options.forceKillAfterMs ?? DEFAULT_FORCE_KILL_AFTER_MS;
  const installSignalHandlers = options.installSignalHandlers ?? true;
  const logger = options.logger ?? console;
  const spawnChild = options.spawnChild ?? spawnDevAllChild;
  const stopProcessGroup = options.stopProcessGroup ?? stopProcessTree;

  const children: Array<{ child: ChildLike; command: DevAllCommand }> = [];
  const activePids = new Set<number>();
  const signalHandlers = new Map<NodeJS.Signals, () => void>();

  let resolved = false;
  let shuttingDown = false;
  let finalExitCode = 0;
  let forceKillTimer: NodeJS.Timeout | undefined;

  let resolveResult!: (exitCode: number) => void;
  const result = new Promise<number>((resolve) => {
    resolveResult = resolve;
  });

  const cleanup = () => {
    if (forceKillTimer) {
      clearTimeout(forceKillTimer);
      forceKillTimer = undefined;
    }

    if (!installSignalHandlers) {
      return;
    }

    for (const [signal, handler] of signalHandlers) {
      process.off(signal, handler);
    }

    signalHandlers.clear();
  };

  const finishIfDone = () => {
    if (resolved || activePids.size > 0) {
      return;
    }

    resolved = true;
    cleanup();
    resolveResult(finalExitCode);
  };

  const requestShutdown = (signal: NodeJS.Signals, exitCode = normalizeExitCode(null, signal)) => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    finalExitCode = exitCode;

    for (const { child } of children) {
      const pid = child.pid;

      if (typeof pid === "number" && activePids.has(pid)) {
        stopProcessGroup(pid, signal);
      }
    }

    if (forceKillAfterMs > 0) {
      forceKillTimer = setTimeout(() => {
        for (const pid of activePids) {
          stopProcessGroup(pid, "SIGKILL");
        }
      }, forceKillAfterMs);
      forceKillTimer.unref?.();
    }

    finishIfDone();
  };

  if (installSignalHandlers) {
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      const handler = () => {
        requestShutdown(signal, normalizeExitCode(null, signal));
      };

      signalHandlers.set(signal, handler);
      process.on(signal, handler);
    }
  }

  logger.log("[dev:all] Starting pnpm dev and pnpm queue:worker.");

  for (const command of commands) {
    const child = spawnChild(command);
    const pid = child.pid;

    children.push({ child, command });

    if (typeof pid !== "number" || pid <= 0) {
      logger.error(`[dev:all] ${command.name} did not provide a valid child pid.`);
      requestShutdown("SIGTERM", 1);
      continue;
    }

    activePids.add(pid);

    child.once("error", (error) => {
      activePids.delete(pid);
      logger.error(`[dev:all] ${command.name} failed to start.`, error);

      if (!shuttingDown) {
        requestShutdown("SIGTERM", 1);
      }

      finishIfDone();
    });

    child.once("exit", (code, signal) => {
      activePids.delete(pid);

      if (!shuttingDown) {
        const exitCode = normalizeExitCode(code, signal);
        const reason = signal ? `signal ${signal}` : `code ${code ?? 0}`;

        if (exitCode === 0) {
          logger.log(
            `[dev:all] ${command.name} exited cleanly (${reason}); stopping remaining processes.`,
          );
        } else {
          logger.error(
            `[dev:all] ${command.name} exited (${reason}); stopping remaining processes.`,
          );
        }

        requestShutdown("SIGTERM", exitCode);
      }

      finishIfDone();
    });
  }

  return {
    result,
    stop: (signal = "SIGTERM") => {
      requestShutdown(signal, normalizeExitCode(null, signal));
    },
  };
}

export async function runDevAll(options: StartDevAllOptions = {}) {
  return startDevAll(options).result;
}

function isDirectExecution() {
  const entryPath = process.argv[1];

  if (!entryPath) {
    return false;
  }

  return import.meta.url === pathToFileURL(entryPath).href;
}

if (isDirectExecution()) {
  runDevAll().then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    (error) => {
      console.error("[dev:all] Fatal supervisor failure.", error);
      process.exitCode = 1;
    },
  );
}
