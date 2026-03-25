import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { LogLike, RunnerOutput } from "../types/index.js";
import {
  checkCliInstalled,
  resolveCliCommand,
  writeAllToStdin,
} from "../utils/process.js";

interface RunCodexInput {
  projectRoot: string;
  prompt: string;
  timeoutMs: number;
  logger: LogLike;
}

export async function runCodex(input: RunCodexInput): Promise<RunnerOutput> {
  const installed = await checkCliInstalled("codex");
  if (!installed) {
    throw new Error("Codex CLI is not installed or unavailable in PATH");
  }

  input.logger.step("spawning CLI (codex exec)");
  input.logger.debug(
    `codex prompt bytes=${Buffer.byteLength(input.prompt, "utf8")}`,
  );

  return runCodexExec(input);
}

async function runCodexExec(input: RunCodexInput): Promise<RunnerOutput> {
  const requestId = randomUUID();
  const output: RunnerOutput = {
    requestId,
    rawMessages: [],
    textFragments: [],
    stderr: [],
  };

  const child = spawn(
    resolveCliCommand("codex"),
    [
      "exec",
      "--json",
      "--ephemeral",
      "--skip-git-repo-check",
      "--cd",
      input.projectRoot,
      "-",
    ],
    {
      cwd: input.projectRoot,
      stdio: ["pipe", "pipe", "pipe"],
      shell: process.platform === "win32",
      env: { ...process.env },
    },
  );

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");

  let stdoutBuffer = "";
  let timedOut = false;

  const timeout = setTimeout(() => {
    timedOut = true;
    if (!child.killed) {
      child.kill("SIGTERM");
      setTimeout(() => {
        if (!child.killed) {
          child.kill("SIGKILL");
        }
      }, 1000);
    }
  }, input.timeoutMs);

  child.stdout.on("data", (chunk: string) => {
    stdoutBuffer += chunk;
    const lines = stdoutBuffer.split("\n");
    stdoutBuffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }

      try {
        const message = JSON.parse(trimmed);
        output.rawMessages.push(message);
        const eventType =
          isObject(message) && typeof message.type === "string"
            ? message.type
            : "unknown";
        input.logger.debug(`codex event: ${eventType}`);
        const text = extractCodexText(message);
        if (text) {
          output.textFragments.push(text);
        }
      } catch {
        output.textFragments.push(trimmed);
      }
    }
  });

  child.stderr.on("data", (chunk: string) => {
    output.stderr.push(chunk);
    input.logger.debug(`codex stderr: ${chunk.trim()}`);
  });

  const writePromise = writeAllToStdin(child.stdin, `${input.prompt}\n`);

  const exitPromise = new Promise<number>((resolve, reject) => {
    child.on("error", (err) => reject(err));
    child.on("exit", (code) => resolve(code ?? 1));
  });

  await writePromise;
  const code = await exitPromise;
  clearTimeout(timeout);

  if (stdoutBuffer.trim()) {
    try {
      const message = JSON.parse(stdoutBuffer.trim());
      output.rawMessages.push(message);
      const text = extractCodexText(message);
      if (text) {
        output.textFragments.push(text);
      }
    } catch {
      output.textFragments.push(stdoutBuffer.trim());
    }
  }

  if (code !== 0) {
    const eventError = extractCodexEventError(output.rawMessages);
    const stderrSnippet = output.stderr.join("").trim();
    if (timedOut) {
      throw new Error(
        `Runner timed out after ${input.timeoutMs}ms${stderrSnippet ? `; codex stderr: ${stderrSnippet}` : ""}`,
      );
    }
    throw new Error(
      `codex exited with code ${code}${eventError ? `: ${eventError}` : ""}${stderrSnippet ? `${eventError ? " |" : ":"} ${stderrSnippet}` : ""}`,
    );
  }

  return output;
}

function extractCodexText(message: unknown): string {
  if (!isObject(message)) {
    return "";
  }

  // codex exec --json streams event envelopes; content commonly lives under
  // item.completed/item fields rather than top-level text/result keys.
  if (isObject(message.item)) {
    const itemText = extractFromItem(message.item);
    if (itemText) {
      return itemText;
    }
  }

  if (typeof message.result === "string") {
    return message.result;
  }

  if (typeof message.output_text === "string") {
    return message.output_text;
  }

  if (typeof message.text === "string") {
    return message.text;
  }

  if (typeof message.delta === "string") {
    return message.delta;
  }

  if (isObject(message.message)) {
    if (typeof message.message.content === "string") {
      return message.message.content;
    }

    if (Array.isArray(message.message.content)) {
      return message.message.content
        .map((part) => {
          if (isObject(part) && typeof part.text === "string") {
            return part.text;
          }
          return "";
        })
        .join("");
    }
  }

  return "";
}

function extractFromItem(item: Record<string, any>): string {
  if (typeof item.text === "string") {
    return item.text;
  }

  if (typeof item.content === "string") {
    return item.content;
  }

  if (Array.isArray(item.content)) {
    return item.content
      .map((part) => {
        if (isObject(part)) {
          if (typeof part.text === "string") {
            return part.text;
          }
          if (typeof part.content === "string") {
            return part.content;
          }
        }
        return "";
      })
      .join("");
  }

  if (isObject(item.message)) {
    if (typeof item.message.content === "string") {
      return item.message.content;
    }

    if (Array.isArray(item.message.content)) {
      return item.message.content
        .map((part) => {
          if (isObject(part) && typeof part.text === "string") {
            return part.text;
          }
          return "";
        })
        .join("");
    }
  }

  return "";
}

function isObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object";
}

function extractCodexEventError(rawMessages: unknown[]): string | undefined {
  for (const message of rawMessages) {
    if (!isObject(message)) {
      continue;
    }

    if (message.type === "error" && typeof message.message === "string") {
      return message.message;
    }

    if (message.type === "turn.failed" && isObject(message.error)) {
      if (typeof message.error.message === "string") {
        return message.error.message;
      }
    }
  }

  return undefined;
}
