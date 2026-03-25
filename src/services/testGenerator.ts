import { loadContext } from "../context/loader.js";
import { runModelTurn } from "../llm/llmCoordinator.js";
import { verifyEntitlement } from "./entitlementService.js";
import {
  parseGeneratedTests,
  validateGeneratedPayload,
} from "../parser/testParser.js";
import type {
  AgentLoopContext,
  FileWriteResult,
  GenerateTestOptions,
  LogLike,
} from "../types/index.js";
import { writeGeneratedTests } from "../writer/fileWriter.js";

interface GenerateTestsInput {
  projectRoot: string;
  moduleName: string;
  options: GenerateTestOptions;
  logger: LogLike;
  objective?: string;
  loopContext?: AgentLoopContext;
}

export async function generateTests(
  input: GenerateTestsInput,
): Promise<FileWriteResult> {
  input.logger.step("verifying existing user subscription access");
  const entitlement = await verifyEntitlement({
    model: input.options.model,
    logger: input.logger,
  });

  if (!entitlement.allowed) {
    throw new Error(
      entitlement.reason ??
        "Access denied: unable to verify existing subscription entitlement.",
    );
  }

  if (entitlement.account) {
    input.logger.info(
      `entitlement verified via ${entitlement.account.provider}${
        entitlement.account.subscriptionType
          ? ` (${entitlement.account.subscriptionType})`
          : ""
      }`,
    );
  }

  const context = await loadContext({
    projectRoot: input.projectRoot,
    moduleName: input.moduleName,
    logger: input.logger,
  });

  const prompt = buildPrompt(context, input.objective, input.loopContext);
  input.logger.step("streaming response from CLI runner");

  const runnerOutput = await runModelTurn({
    projectRoot: input.projectRoot,
    options: {
      ...input.options,
      objective: input.objective ?? "Generate tests",
      moduleName: input.moduleName,
      maxIterations: 1,
      permissionPolicy: "ask",
      enableWebSearch: false,
      artifactsDir: "",
      rollbackOnAbort: false,
    },
    logger: input.logger,
    basePrompt: prompt,
    loopContext: input.loopContext ?? {
      previousFailures: [],
      previousAttemptSummaries: [],
    },
  });

  input.logger.step("parsing and validating response");
  const payload = parseGeneratedTests(
    runnerOutput.rawMessages,
    runnerOutput.textFragments,
  );
  validateGeneratedPayload(payload);

  input.logger.step("writing test files");
  return writeGeneratedTests({
    projectRoot: input.projectRoot,
    moduleSlug: context.moduleSlug,
    payload,
    dryRun: input.options.dryRun,
    logger: input.logger,
  });
}

function buildPrompt(
  context: Awaited<ReturnType<typeof loadContext>>,
  objective?: string,
  loopContext?: AgentLoopContext,
): string {
  const specSection = context.specFiles
    .map((f) => `FILE: ${f.path}\n${f.content}`)
    .join("\n\n---\n\n");
  const guidelineSection = context.guidelineFiles
    .map((f) => `FILE: ${f.path}\n${f.content}`)
    .join("\n\n---\n\n");
  const sourceSection = context.sourceFiles
    .map((f) => `FILE: ${f.path}\n${f.content}`)
    .join("\n\n---\n\n");

  const frameworkHint =
    context.testFramework === "unknown"
      ? "Use the dominant style from source code and default to Jest conventions."
      : `Target ${context.testFramework} style.`;

  const failureHints = (loopContext?.previousFailures ?? [])
    .slice(0, 5)
    .map((f, index) => {
      return `${index + 1}) [${f.category}] ${f.message}${f.file ? ` @ ${f.file}${f.line ? `:${f.line}` : ""}` : ""}`;
    })
    .join("\n");

  return [
    "ROLE: Senior QA engineer.",
    `TASK: ${objective ?? "Generate production-grade tests strictly from provided spec/guidelines/code context."}`,
    "RULES:",
    "1) No hallucination. Do not invent APIs not present in source or spec.",
    "2) Output STRICT JSON only.",
    '3) Output schema exactly: {"files":[{"path":"string","content":"string"}]}',
    "4) Include only test files.",
    `5) ${frameworkHint}`,
    "SPEC:",
    specSection,
    "TEST GUIDELINES:",
    guidelineSection,
    "CODE SNIPPETS:",
    sourceSection,
    failureHints ? "LATEST FAILURES:" : "",
    failureHints,
  ].join("\n\n");
}
