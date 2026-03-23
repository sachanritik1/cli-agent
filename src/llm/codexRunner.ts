import { randomUUID } from "node:crypto";
import type {
  LogLike,
  ProcessSessionConfig,
  RunnerOutput,
} from "../types/index.js";
import { checkCliInstalled } from "../utils/process.js";
import { runSessionRequest } from "./sessionManager.js";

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

  const config: ProcessSessionConfig = {
    key: `codex:${input.projectRoot}`,
    command: "codex",
    args: [
      "--print",
      "--output-format",
      "json",
      "--input-format",
      "stream-json",
    ],
    cwd: input.projectRoot,
    idleTtlMs: 90_000,
  };

  input.logger.step("spawning CLI (codex)");
  return runSessionRequest(
    config,
    {
      requestId: randomUUID(),
      prompt: input.prompt,
      timeoutMs: input.timeoutMs,
    },
    input.logger,
  );
}
