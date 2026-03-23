import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { NdjsonStreamParser } from "../parser/streamParser.js";
import type {
  LogLike,
  ProcessSessionConfig,
  RunnerOutput,
  RunnerRequest,
} from "../types/index.js";

interface PendingRequest {
  id: string;
  resolve: (value: RunnerOutput) => void;
  reject: (error: Error) => void;
  output: RunnerOutput;
  timeout: NodeJS.Timeout;
}

interface Session {
  key: string;
  idleTtlMs: number;
  process: ChildProcessWithoutNullStreams;
  parser: NdjsonStreamParser;
  pending: Map<string, PendingRequest>;
  stderr: string[];
  queue: Promise<void>;
  idleTimer?: NodeJS.Timeout;
}

const sessions = new Map<string, Session>();
const MAX_ACTIVE_REQUESTS = 4;
let activeRequests = 0;

export async function runSessionRequest(
  config: ProcessSessionConfig,
  request: RunnerRequest,
  logger: LogLike,
): Promise<RunnerOutput> {
  await acquireConcurrencySlot();

  try {
    const session = await ensureSession(config, logger);

    return await new Promise<RunnerOutput>((resolve, reject) => {
      const requestId = request.requestId || randomUUID();
      const output: RunnerOutput = {
        requestId,
        rawMessages: [],
        textFragments: [],
        stderr: [],
      };

      const timeout = setTimeout(() => {
        session.pending.delete(requestId);
        reject(new Error(`Runner timed out after ${request.timeoutMs}ms`));
      }, request.timeoutMs);

      const pending: PendingRequest = {
        id: requestId,
        resolve,
        reject,
        output,
        timeout,
      };

      session.pending.set(requestId, pending);

      session.queue = session.queue
        .then(async () => {
          clearIdleTimer(config.key);
          const line =
            JSON.stringify({
              type: "prompt",
              id: requestId,
              prompt: request.prompt,
            }) + "\n";
          await writeToProcess(session.process, line);
        })
        .catch((err) => {
          clearTimeout(timeout);
          session.pending.delete(requestId);
          reject(
            err instanceof Error ? err : new Error("Failed to send request"),
          );
        });
    });
  } finally {
    releaseConcurrencySlot();
  }
}

export function disposeAllSessions(): void {
  for (const key of sessions.keys()) {
    disposeSession(key);
  }
}

async function ensureSession(
  config: ProcessSessionConfig,
  logger: LogLike,
): Promise<Session> {
  const existing = sessions.get(config.key);
  if (
    existing &&
    existing.process.exitCode === null &&
    !existing.process.killed
  ) {
    return existing;
  }

  logger.step(`spawning ${config.command} session`);

  const child = spawn(config.command, config.args, {
    cwd: config.cwd,
    env: { ...process.env, ...(config.env ?? {}) },
    stdio: ["pipe", "pipe", "pipe"],
    shell: false,
  });

  const parser = new NdjsonStreamParser();
  const session: Session = {
    key: config.key,
    idleTtlMs: config.idleTtlMs,
    process: child,
    parser,
    pending: new Map(),
    stderr: [],
    queue: Promise.resolve(),
  };

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");

  child.stdout.on("data", (chunk: string) => parser.push(chunk));
  child.stdout.on("end", () => parser.end());
  child.stderr.on("data", (chunk: string) => {
    session.stderr.push(chunk);
  });

  parser.on("event", (event) => {
    if (event.type === "parse-error") {
      logger.debug(`stream parse error ${event.error.message}`);
      return;
    }

    if (event.type !== "message") {
      return;
    }

    handleMessage(session, event.message);
  });

  child.on("error", (err) => {
    rejectAll(
      session,
      err instanceof Error ? err : new Error("Failed to start process"),
    );
    disposeSession(config.key);
  });

  child.on("exit", (code, signal) => {
    if (session.pending.size > 0 || code !== 0) {
      rejectAll(
        session,
        new Error(
          `${config.command} exited with code ${String(code)} signal ${String(signal)}`,
        ),
      );
    }
    disposeSession(config.key);
  });

  sessions.set(config.key, session);
  setIdleTimer(config.key, config.idleTtlMs);
  return session;
}

function handleMessage(session: Session, message: unknown): void {
  if (!isObject(message)) {
    return;
  }

  const id = typeof message.id === "string" ? message.id : undefined;
  if (!id) {
    return;
  }

  const pending = session.pending.get(id);
  if (!pending) {
    return;
  }

  pending.output.rawMessages.push(message);

  const text =
    (typeof message.delta === "string" && message.delta) ||
    (typeof message.text === "string" && message.text) ||
    (typeof message.output_text === "string" && message.output_text) ||
    "";

  if (text) {
    pending.output.textFragments.push(text);
  }

  const done =
    message.done === true ||
    message.type === "final" ||
    message.event === "done";
  if (done) {
    clearTimeout(pending.timeout);
    pending.output.stderr = [...session.stderr];
    session.pending.delete(id);
    setIdleTimer(session.key, session.idleTtlMs);
    pending.resolve(pending.output);
  }
}

function rejectAll(session: Session, error: Error): void {
  for (const pending of session.pending.values()) {
    clearTimeout(pending.timeout);
    pending.reject(error);
  }
  session.pending.clear();
}

function disposeSession(key: string): void {
  const session = sessions.get(key);
  if (!session) {
    return;
  }

  clearTimeout(session.idleTimer);
  if (session.process.exitCode === null && !session.process.killed) {
    session.process.kill("SIGTERM");
    void delay(200).then(() => {
      if (session.process.exitCode === null && !session.process.killed) {
        session.process.kill("SIGKILL");
      }
    });
  }

  sessions.delete(key);
}

function setIdleTimer(key: string, idleTtlMs: number): void {
  const session = sessions.get(key);
  if (!session) {
    return;
  }
  clearTimeout(session.idleTimer);
  session.idleTimer = setTimeout(() => disposeSession(key), idleTtlMs);
}

function clearIdleTimer(key: string): void {
  const session = sessions.get(key);
  if (!session || !session.idleTimer) {
    return;
  }
  clearTimeout(session.idleTimer);
}

async function writeToProcess(
  processRef: ChildProcessWithoutNullStreams,
  payload: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const ok = processRef.stdin.write(payload, (err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });

    if (!ok) {
      processRef.stdin.once("drain", resolve);
    }
  });
}

async function acquireConcurrencySlot(): Promise<void> {
  while (activeRequests >= MAX_ACTIVE_REQUESTS) {
    await delay(20);
  }
  activeRequests += 1;
}

function releaseConcurrencySlot(): void {
  activeRequests = Math.max(0, activeRequests - 1);
}

function isObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object";
}

process.once("SIGINT", () => disposeAllSessions());
process.once("SIGTERM", () => disposeAllSessions());
process.once("exit", () => disposeAllSessions());
