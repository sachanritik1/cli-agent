import { runClaude } from "./claudeRunner.js";
import { runCodex } from "./codexRunner.js";
import type {
  AgentLoopContext,
  AgentOptions,
  LogLike,
  RunnerOutput,
} from "../types/index.js";

interface RunModelTurnInput {
  projectRoot: string;
  options: AgentOptions;
  logger: LogLike;
  basePrompt: string;
  loopContext: AgentLoopContext;
}

export async function runModelTurn(
  input: RunModelTurnInput,
): Promise<RunnerOutput> {
  const prompt = buildIterationPrompt(input.basePrompt, input.loopContext);
  if (input.options.model === "claude") {
    return runClaude({
      projectRoot: input.projectRoot,
      prompt,
      timeoutMs: input.options.timeoutMs,
      logger: input.logger,
    });
  }

  return runCodex({
    projectRoot: input.projectRoot,
    prompt,
    timeoutMs: input.options.timeoutMs,
    logger: input.logger,
  });
}

function buildIterationPrompt(
  basePrompt: string,
  context: AgentLoopContext,
): string {
  const failures = context.previousFailures
    .slice(0, 8)
    .map(
      (f, i) =>
        `${i + 1}. [${f.category}] ${f.message}${f.file ? ` @ ${f.file}${f.line ? `:${f.line}` : ""}` : ""}`,
    )
    .join("\n");

  const attemptSummary = context.previousAttemptSummaries
    .slice(-3)
    .map((s, i) => `Attempt ${i + 1}: ${s}`)
    .join("\n");

  const sections = [basePrompt];

  if (attemptSummary) {
    sections.push("PREVIOUS ATTEMPTS:");
    sections.push(attemptSummary);
  }

  if (failures) {
    sections.push("LATEST FAILURES:");
    sections.push(failures);
    sections.push("Prioritize fixing these failures with minimal code churn.");
  }

  return sections.join("\n\n");
}
