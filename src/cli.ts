#!/usr/bin/env node
import { Command } from "commander";
import { runAgentCommand } from "./commands/generateTest.js";

const program = new Command();

program
  .name("cli-agent")
  .description(
    "Generalized coding-agent loop for iterative code generation and repair",
  )
  .argument(
    "[input...]",
    "Optional objective words, or legacy single module name",
  )
  .option("--module <module>", "Target module name, for example: portfolio")
  .option("--objective <objective>", "High-level objective for the agent loop")
  .option("--model <model>", "Model runner: claude or codex", "claude")
  .option("--dry-run", "Preview file writes without writing to disk", false)
  .option("--verbose", "Enable verbose logs", false)
  .option(
    "--test-command <testCommand>",
    "Override test command, for example: pnpm test -- --runInBand",
  )
  .option(
    "--resume-run-id <resumeRunId>",
    "Resume from an existing run checkpoint id",
  )
  .option(
    "--enable-web-search",
    "Enable search augmentation (local docs + provider notices)",
    false,
  )
  .option(
    "--rollback-on-abort",
    "Rollback latest written files when run aborts",
    true,
  )
  .option("--no-rollback-on-abort", "Do not rollback files on aborted runs")
  .option(
    "--max-iterations <maxIterations>",
    "Maximum planning/execution loop iterations (1-10)",
    "3",
  )
  .option(
    "--permission-policy <permissionPolicy>",
    "Permission mode: ask, auto-safe, or deny",
    "ask",
  )
  .option(
    "--timeout-ms <timeoutMs>",
    "Request timeout in milliseconds",
    "120000",
  )
  .action(
    async (
      inputWords: string[] | undefined,
      options: Record<string, unknown>,
    ) => {
      try {
        const resolved = resolveCommandInput(inputWords, options);
        if (!resolved.moduleName) {
          program.outputHelp();
          return;
        }

        await runAgentCommand({
          moduleName: resolved.moduleName,
          objective: resolved.objective,
          model: typeof options.model === "string" ? options.model : undefined,
          dryRun: Boolean(options.dryRun),
          verbose: Boolean(options.verbose),
          permissionPolicy:
            typeof options.permissionPolicy === "string"
              ? options.permissionPolicy
              : undefined,
          maxIterations:
            typeof options.maxIterations === "string" &&
            Number.isFinite(Number(options.maxIterations))
              ? Number(options.maxIterations)
              : undefined,
          testCommand:
            typeof options.testCommand === "string"
              ? options.testCommand
              : undefined,
          resumeRunId:
            typeof options.resumeRunId === "string"
              ? options.resumeRunId
              : undefined,
          enableWebSearch: Boolean(options.enableWebSearch),
          rollbackOnAbort:
            typeof options.rollbackOnAbort === "boolean"
              ? options.rollbackOnAbort
              : undefined,
          timeoutMs:
            typeof options.timeoutMs === "string" &&
            Number.isFinite(Number(options.timeoutMs))
              ? Number(options.timeoutMs)
              : undefined,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown failure";
        console.error(`[cli-agent] ${message}`);
        process.exitCode = 1;
      }
    },
  );

program.alias("generate-test");

await program.parseAsync(process.argv);

function resolveCommandInput(
  inputWords: string[] | undefined,
  options: Record<string, unknown>,
): { moduleName?: string; objective?: string } {
  const fromFlag =
    typeof options.module === "string" && options.module.trim()
      ? options.module.trim()
      : undefined;
  const explicitObjective =
    typeof options.objective === "string" && options.objective.trim()
      ? options.objective.trim()
      : undefined;

  if (fromFlag) {
    return {
      moduleName: fromFlag,
      objective:
        explicitObjective ||
        (inputWords && inputWords.length > 0
          ? inputWords.join(" ")
          : undefined),
    };
  }

  if (explicitObjective) {
    if (!inputWords || inputWords.length === 0) {
      throw new Error("Module is required when --objective is provided.");
    }

    return {
      moduleName: inputWords[0],
      objective: explicitObjective,
    };
  }

  if (!inputWords || inputWords.length === 0) {
    return {};
  }

  if (inputWords.length === 1) {
    return {
      moduleName: inputWords[0],
      objective: undefined,
    };
  }

  return {
    moduleName: inputWords[0],
    objective: inputWords.slice(1).join(" "),
  };
}
