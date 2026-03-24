import { randomUUID } from "node:crypto";
import type { LogLike, RunnerOutput } from "../types/index.js";
import { withTimeout } from "../utils/process.js";

interface RunClaudeInput {
  projectRoot: string;
  prompt: string;
  timeoutMs: number;
  logger: LogLike;
}

export async function runClaude(input: RunClaudeInput): Promise<RunnerOutput> {
  input.logger.step("running Claude via SDK (existing local auth)");

  const sdk = await import("@anthropic-ai/claude-agent-sdk");
  const query = typeof sdk.query === "function" ? sdk.query : undefined;

  if (!query) {
    throw new Error("Claude SDK query() export is unavailable.");
  }

  const requestId = randomUUID();

  return withTimeout(
    collectQueryOutput(query, {
      requestId,
      prompt: input.prompt,
      projectRoot: input.projectRoot,
      logger: input.logger,
    }),
    input.timeoutMs,
    `Runner timed out after ${input.timeoutMs}ms`,
  );
}

async function collectQueryOutput(
  query: (params: {
    prompt: string;
    options?: Record<string, unknown>;
  }) => AsyncIterable<unknown> & { close?: () => void },
  input: {
    requestId: string;
    prompt: string;
    projectRoot: string;
    logger: LogLike;
  },
): Promise<RunnerOutput> {
  const output: RunnerOutput = {
    requestId: input.requestId,
    rawMessages: [],
    textFragments: [],
    stderr: [],
  };

  const stream = query({
    prompt: input.prompt,
    options: {
      cwd: input.projectRoot,
      model: "sonnet",
      maxTurns: 1,
      includePartialMessages: true,
      settingSources: ["user", "project", "local"],
      permissionMode: "acceptEdits",
      allowedTools: ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
      env: {
        ...process.env,
        CLAUDE_AGENT_SDK_CLIENT_APP: "generate-test-cli",
      },
    },
  });

  try {
    for await (const message of stream) {
      output.rawMessages.push(message);
      const text = extractTextFromSdkMessage(message);
      if (text) {
        output.textFragments.push(text);
      }
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "unknown Claude SDK error";
    throw new Error(`Claude SDK query failed: ${message}`);
  } finally {
    stream.close?.();
  }

  if (output.textFragments.length === 0) {
    input.logger.debug("Claude SDK returned no text fragments");
  }

  return output;
}

function extractTextFromSdkMessage(message: unknown): string {
  if (!isObject(message)) {
    return "";
  }

  if (message.type === "result" && typeof message.result === "string") {
    return message.result;
  }

  if (
    message.type === "stream_event" &&
    isObject(message.event) &&
    isObject(message.event.delta) &&
    typeof message.event.delta.text === "string"
  ) {
    return message.event.delta.text;
  }

  if (message.type === "assistant" && isObject(message.message)) {
    const content = Array.isArray(message.message.content)
      ? message.message.content
      : [];
    const text = content
      .map((part) => {
        if (isObject(part) && typeof part.text === "string") {
          return part.text;
        }
        return "";
      })
      .join("");
    return text;
  }

  return "";
}

function isObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object";
}
