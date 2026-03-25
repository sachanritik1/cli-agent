import { spawn } from "node:child_process";

export async function checkCliInstalled(
  command: string,
  timeoutMs = 3000,
): Promise<boolean> {
  const candidates =
    process.platform === "win32"
      ? [command, `${command}.cmd`, `${command}.exe`]
      : [command];

  for (const candidate of candidates) {
    const ok = await probeExecutable(candidate, timeoutMs);
    if (ok) {
      return true;
    }
  }

  return false;
}

export function resolveCliCommand(command: string): string {
  if (process.platform === "win32") {
    if (command.endsWith(".cmd") || command.endsWith(".exe")) {
      return command;
    }
    return `${command}.cmd`;
  }

  return command;
}

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(message));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

export async function writeAllToStdin(
  writable: NodeJS.WritableStream,
  payload: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const ok = writable.write(payload, (err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });

    if (!ok) {
      writable.once("drain", resolve);
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      writable.off("finish", onFinish);
      reject(err);
    };
    const onFinish = () => {
      writable.off("error", onError);
      resolve();
    };

    writable.once("error", onError);
    writable.once("finish", onFinish);
    writable.end();
  });
}

async function probeExecutable(
  command: string,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const child = spawn(command, ["--version"], {
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve(false);
    }, timeoutMs);

    const done = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok);
    };

    child.on("error", () => done(false));
    child.on("exit", (code) => done(code === 0));

    child.stdout.resume();
    child.stderr.resume();
  });
}
