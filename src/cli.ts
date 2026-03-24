#!/usr/bin/env node
import { Command } from "commander";
import { runGenerateTestCommand } from "./commands/generateTest.js";

const program = new Command();

program
  .name("generate-test")
  .description(
    "Generate tests from local specs and code context using Claude or Codex CLI",
  )
  .argument("[module]", "Module name, for example: portfolio")
  .option("--model <model>", "Model runner: claude or codex", "claude")
  .option("--dry-run", "Preview file writes without writing to disk", false)
  .option("--verbose", "Enable verbose logs", false)
  .option(
    "--timeout-ms <timeoutMs>",
    "Request timeout in milliseconds",
    "120000",
  )
  .action(
    async (
      moduleName: string | undefined,
      options: Record<string, unknown>,
    ) => {
      try {
        if (!moduleName) {
          program.outputHelp();
          return;
        }

        await runGenerateTestCommand({
          moduleName,
          model: typeof options.model === "string" ? options.model : undefined,
          dryRun: Boolean(options.dryRun),
          verbose: Boolean(options.verbose),
          timeoutMs:
            typeof options.timeoutMs === "string" &&
            Number.isFinite(Number(options.timeoutMs))
              ? Number(options.timeoutMs)
              : undefined,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown failure";
        console.error(`[generate-test] ${message}`);
        process.exitCode = 1;
      }
    },
  );

await program.parseAsync(process.argv);
