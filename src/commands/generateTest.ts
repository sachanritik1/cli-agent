import { resolve } from "node:path";
import { generateTests } from "../services/testGenerator.js";
import type { GenerateTestOptions, ModelName } from "../types/index.js";
import { Logger } from "../utils/logger.js";

interface GenerateTestCommandInput {
  moduleName: string;
  model?: string;
  dryRun?: boolean;
  verbose?: boolean;
  timeoutMs?: number;
}

export async function runGenerateTestCommand(
  input: GenerateTestCommandInput,
): Promise<void> {
  const logger = new Logger(Boolean(input.verbose));
  const moduleName = normalizeModuleName(input.moduleName);

  const model = normalizeModel(input.model);
  const options: GenerateTestOptions = {
    model,
    dryRun: Boolean(input.dryRun),
    verbose: Boolean(input.verbose),
    timeoutMs: input.timeoutMs ?? 120_000,
    authStrategy: "existing-user-subscription",
  };

  logger.step("loading context");
  await generateTests({
    projectRoot: resolve(process.cwd()),
    moduleName,
    options,
    logger,
  });

  logger.step("done");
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
