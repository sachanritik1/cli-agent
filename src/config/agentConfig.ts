import { join } from "node:path";
import type {
  AgentOptions,
  ModelName,
  PermissionPolicy,
} from "../types/index.js";

interface BuildAgentOptionsInput {
  moduleName: string;
  objective: string;
  model: ModelName;
  dryRun: boolean;
  verbose: boolean;
  timeoutMs: number;
  maxIterations: number;
  permissionPolicy: PermissionPolicy;
  testCommand?: string;
  resumeRunId?: string;
  enableWebSearch?: boolean;
  rollbackOnAbort?: boolean;
  projectRoot: string;
}

export function buildAgentOptions(input: BuildAgentOptionsInput): AgentOptions {
  const envMaxIterations = toNumber(process.env.CLI_AGENT_MAX_ITERATIONS);
  const envTimeout = toNumber(process.env.CLI_AGENT_TIMEOUT_MS);
  const envPolicy = normalizePolicy(process.env.CLI_AGENT_PERMISSION_POLICY);
  const envArtifacts = process.env.CLI_AGENT_ARTIFACTS_DIR?.trim();

  const maxIterations = input.maxIterations || envMaxIterations || 5;
  const timeoutMs = input.timeoutMs || envTimeout || 120_000;

  return {
    objective: input.objective,
    moduleName: input.moduleName,
    model: input.model,
    dryRun: input.dryRun,
    verbose: input.verbose,
    timeoutMs,
    maxIterations,
    permissionPolicy: input.permissionPolicy || envPolicy || "ask",
    testCommand: input.testCommand,
    resumeRunId: input.resumeRunId,
    enableWebSearch:
      input.enableWebSearch ??
      normalizeBoolean(process.env.CLI_AGENT_ENABLE_WEB_SEARCH) ??
      false,
    artifactsDir: envArtifacts || join(input.projectRoot, ".cli-agent", "runs"),
    rollbackOnAbort:
      input.rollbackOnAbort ??
      normalizeBoolean(process.env.CLI_AGENT_ROLLBACK_ON_ABORT) ??
      true,
    authStrategy: "existing-user-subscription",
  };
}

function normalizePolicy(
  value: string | undefined,
): PermissionPolicy | undefined {
  if (!value) {
    return undefined;
  }
  if (value === "ask" || value === "auto-safe" || value === "deny") {
    return value;
  }
  return undefined;
}

function toNumber(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeBoolean(value: string | undefined): boolean | undefined {
  if (!value) {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "1" || normalized === "true" || normalized === "yes") {
    return true;
  }
  if (normalized === "0" || normalized === "false" || normalized === "no") {
    return false;
  }
  return undefined;
}
