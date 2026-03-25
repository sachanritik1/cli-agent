import { resolve } from "node:path";
import { buildAgentOptions } from "../config/agentConfig.js";
import { runAgentLoop } from "../services/loopController.js";
import type { ModelName, PermissionPolicy } from "../types/index.js";
import { Logger } from "../utils/logger.js";

interface AgentCommandInput {
  moduleName: string;
  objective?: string;
  model?: string;
  dryRun?: boolean;
  verbose?: boolean;
  timeoutMs?: number;
  maxIterations?: number;
  permissionPolicy?: string;
  testCommand?: string;
  resumeRunId?: string;
  enableWebSearch?: boolean;
  rollbackOnAbort?: boolean;
}

export async function runAgentCommand(input: AgentCommandInput): Promise<void> {
  const logger = new Logger(Boolean(input.verbose));
  const moduleName = normalizeModuleName(input.moduleName);

  const projectRoot = resolve(process.cwd());
  const options = buildAgentOptions({
    projectRoot,
    objective:
      input.objective?.trim() ||
      `Generate production-grade tests for module ${moduleName} from local docs and source context.`,
    moduleName,
    model: normalizeModel(input.model),
    dryRun: Boolean(input.dryRun),
    verbose: Boolean(input.verbose),
    timeoutMs: input.timeoutMs ?? 120_000,
    maxIterations: normalizeMaxIterations(input.maxIterations),
    permissionPolicy: normalizePermissionPolicy(input.permissionPolicy),
    testCommand: input.testCommand,
    resumeRunId: input.resumeRunId,
    enableWebSearch: input.enableWebSearch,
    rollbackOnAbort: input.rollbackOnAbort,
  });

  logger.step("starting coding-agent loop");
  const summary = await runAgentLoop({
    projectRoot,
    options,
    logger,
  });

  logger.info(
    `summary: stop=${summary.stopReason} iterations=${summary.iterations.length} started=${summary.startedAt} completed=${summary.completedAt}`,
  );

  logger.step("done");
}

export async function runGenerateTestCommand(
  input: AgentCommandInput,
): Promise<void> {
  await runAgentCommand(input);
}

function normalizeModel(value: string | undefined): ModelName {
  if (!value || value === "claude") {
    return "claude";
  }
  if (value === "codex") {
    return "codex";
  }
  throw new Error("Invalid model. Use claude or codex.");
}

function normalizeModuleName(input: string): string {
  const value = input.trim();
  if (!value) {
    throw new Error("Module name is required");
  }

  if (value.includes("..") || value.includes("/") || value.includes("\\")) {
    throw new Error("Module name must not contain path traversal characters");
  }

  return value;
}

function normalizePermissionPolicy(
  value: string | undefined,
): PermissionPolicy {
  if (!value || value === "ask") {
    return "ask";
  }
  if (value === "auto-safe") {
    return "auto-safe";
  }
  if (value === "deny") {
    return "deny";
  }

  throw new Error("Invalid permission policy. Use ask, auto-safe, or deny.");
}

function normalizeMaxIterations(value: number | undefined): number {
  if (!value) {
    return 3;
  }

  if (!Number.isInteger(value) || value < 1 || value > 10) {
    throw new Error("maxIterations must be an integer between 1 and 10.");
  }

  return value;
}
