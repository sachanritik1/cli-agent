import { randomUUID } from "node:crypto";
import type {
  LogLike,
  ProcessSessionConfig,
  RunnerOutput,
} from "../types/index.js";
import { checkCliInstalled } from "../utils/process.js";
import { runSessionRequest } from "./sessionManager.js";

interface RunClaudeInput {
  projectRoot: string;
  prompt: string;
  timeoutMs: number;
  logger: LogLike;
}

export async function runClaude(input: RunClaudeInput): Promise<RunnerOutput> {
  const installed = await checkCliInstalled("claude");
  if (!installed) {
    throw new Error("Claude CLI is not installed or unavailable in PATH");
  }

  const config: ProcessSessionConfig = {
    key: `claude:${input.projectRoot}`,
    command: "claude",
    args: [
      "--print",
      "--output-format",
      "json",
      "--input-format",
      "stream-json",
      "--allowedTools",
      "Read,Write,Edit,Bash,Glob,Grep",
      "--permission-mode",
      "acceptEdits",
      "--model",
      "sonnet",
    ],
    cwd: input.projectRoot,
    idleTtlMs: 90_000,
  };

  input.logger.step("spawning CLI (claude)");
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
