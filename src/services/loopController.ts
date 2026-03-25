import { randomUUID } from "node:crypto";
import { generateTests } from "./testGenerator.js";
import { checkPermission } from "./permissionMediator.js";
import { runTests } from "./testRunner.js";
import { SessionStorage } from "./sessionStorage.js";
import { TelemetryCollector } from "./telemetryCollector.js";
import { rollbackGeneratedTests } from "../writer/fileWriter.js";
import { searchLocalDocs, searchWebDisabledNotice } from "./searchService.js";
import type {
  AgentActionProposal,
  AgentLoopContext,
  AgentIterationRecord,
  AgentOptions,
  AgentRunSummary,
  AgentStopReason,
  FailureInfo,
  GenerateTestOptions,
  SessionCheckpoint,
  LogLike,
} from "../types/index.js";

interface RunAgentLoopInput {
  projectRoot: string;
  options: AgentOptions;
  logger: LogLike;
}

export async function runAgentLoop(
  input: RunAgentLoopInput,
): Promise<AgentRunSummary> {
  const runId = input.options.resumeRunId ?? randomUUID();
  const storage = new SessionStorage({
    artifactsDir: input.options.artifactsDir,
  });
  await storage.ensureReady();
  const telemetry = new TelemetryCollector({
    runId,
    storage,
    logger: input.logger,
  });

  await telemetry.emit({
    type: "run-start",
    data: {
      objective: input.options.objective,
      model: input.options.model,
      maxIterations: input.options.maxIterations,
      moduleName: input.options.moduleName,
    },
  });

  const resumed = input.options.resumeRunId
    ? await storage.loadCheckpoint(input.options.resumeRunId)
    : null;

  const iterations: AgentIterationRecord[] = resumed?.iterations ?? [];
  const previousFailures: FailureInfo[] = [];
  const previousAttemptSummaries: string[] = [];
  let latestCheckpointEntries: import("../types/index.js").FileCheckpointEntry[] =
    [];
  let stopReason: AgentStopReason = "max-iterations";
  const startedAt = resumed?.createdAt ?? new Date().toISOString();
  let completedAt = new Date().toISOString();

  const firstIteration = resumed ? resumed.latestIteration + 1 : 1;

  for (
    let iteration = firstIteration;
    iteration <= input.options.maxIterations;
    iteration += 1
  ) {
    const action = planNextAction(input.options, previousFailures);
    const record: AgentIterationRecord = {
      iteration,
      state: "planning",
      action,
      startedAt: new Date().toISOString(),
    };
    iterations.push(record);

    await telemetry.emit({
      iteration,
      type: "action-proposed",
      data: {
        action: action.type,
        detail: action.detail,
      },
    });

    const approval = await checkPermission({
      policy: input.options.permissionPolicy,
      action,
      logger: input.logger,
    });

    await telemetry.emit({
      iteration,
      type: "permission-decision",
      data: {
        approved: approval.approved,
        reason: approval.reason,
        action: action.type,
      },
    });

    if (!approval.approved) {
      record.state = "done";
      record.completedAt = new Date().toISOString();
      record.success = false;
      record.notes = approval.reason;
      stopReason = "permission-denied";
      completedAt = new Date().toISOString();

      if (input.options.rollbackOnAbort && latestCheckpointEntries.length > 0) {
        await rollbackGeneratedTests(latestCheckpointEntries, input.logger);
        await telemetry.emit({
          iteration,
          type: "rollback-applied",
          data: {
            count: latestCheckpointEntries.length,
            reason: "permission-denied",
          },
        });
      }
      break;
    }

    try {
      record.state = "executing";
      const loopContext: AgentLoopContext = {
        previousFailures,
        previousAttemptSummaries,
      };

      const writeResult = await executeIteration(
        input,
        input.options.moduleName,
        loopContext,
      );
      latestCheckpointEntries = writeResult.checkpointEntries;

      await telemetry.emit({
        iteration,
        type: "checkpoint-saved",
        data: {
          files: writeResult.writtenPaths,
        },
      });

      record.state = "analyzing";

      const shellProposal: AgentActionProposal = {
        type: "shell-exec",
        detail: `Run test command for module ${input.options.moduleName}`,
      };
      const shellApproval = await checkPermission({
        policy: input.options.permissionPolicy,
        action: shellProposal,
        logger: input.logger,
      });

      await telemetry.emit({
        iteration,
        type: "permission-decision",
        data: {
          approved: shellApproval.approved,
          reason: shellApproval.reason,
          action: shellProposal.type,
        },
      });

      if (!shellApproval.approved) {
        stopReason = "permission-denied";
        record.completedAt = new Date().toISOString();
        record.success = false;
        record.notes = shellApproval.reason;
        completedAt = record.completedAt;

        if (
          input.options.rollbackOnAbort &&
          latestCheckpointEntries.length > 0
        ) {
          await rollbackGeneratedTests(latestCheckpointEntries, input.logger);
          await telemetry.emit({
            iteration,
            type: "rollback-applied",
            data: {
              count: latestCheckpointEntries.length,
              reason: "test-permission-denied",
            },
          });
        }
        break;
      }

      const testResult = await runTests({
        projectRoot: input.projectRoot,
        moduleName: input.options.moduleName,
        timeoutMs: input.options.timeoutMs,
        logger: input.logger,
        overrideCommand: input.options.testCommand,
      });

      loopContext.latestTestResult = testResult;

      await telemetry.emit({
        iteration,
        type: "test-result",
        data: {
          passed: testResult.passed,
          command: testResult.command,
          exitCode: testResult.exitCode,
          durationMs: testResult.durationMs,
          failures: testResult.failures.length,
          timedOut: testResult.timedOut,
        },
      });

      if (testResult.passed) {
        record.state = "done";
        record.completedAt = new Date().toISOString();
        record.success = true;
        record.notes = `Tests passed using: ${testResult.command}`;
        stopReason = "success";
        completedAt = record.completedAt;
        break;
      }

      previousFailures.push(...testResult.failures);
      previousAttemptSummaries.push(
        `Iteration ${iteration}: generated ${writeResult.writtenPaths.length} files, tests failed (${testResult.failures.length} failures).`,
      );
      record.state = "deciding";
      record.completedAt = new Date().toISOString();
      record.success = false;
      record.notes = `Tests failed: ${testResult.failures.length} issue(s).`;

      for (const failure of testResult.failures) {
        await telemetry.emit({
          iteration,
          type: "failure-classified",
          data: {
            category: failure.category,
            message: failure.message,
            fingerprint: failure.fingerprint,
          },
        });
      }

      if (hasRepeatedFailure(previousFailures)) {
        stopReason = "repeated-failure";
        completedAt = record.completedAt;
        if (
          input.options.rollbackOnAbort &&
          latestCheckpointEntries.length > 0
        ) {
          await rollbackGeneratedTests(latestCheckpointEntries, input.logger);
          await telemetry.emit({
            iteration,
            type: "rollback-applied",
            data: {
              count: latestCheckpointEntries.length,
              reason: "repeated-failure",
            },
          });
        }
        break;
      }

      if (input.options.enableWebSearch) {
        const localResults = await searchLocalDocs({
          projectRoot: input.projectRoot,
          moduleName: input.options.moduleName,
          query: "failure",
          logger: input.logger,
        });
        if (localResults.length === 0) {
          const message = await searchWebDisabledNotice();
          previousAttemptSummaries.push(message);
        } else {
          previousAttemptSummaries.push(
            `Doc hints: ${localResults.join(" | ")}`,
          );
        }
      }

      if (iteration === input.options.maxIterations) {
        stopReason = "max-iterations";
        completedAt = record.completedAt;
        break;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      record.state = "analyzing";
      record.completedAt = new Date().toISOString();
      record.success = false;
      record.notes = message;
      input.logger.error(`iteration ${iteration} failed: ${message}`);

      await telemetry.emit({
        iteration,
        type: "model-output",
        data: {
          success: false,
          error: message,
        },
      });

      if (iteration === input.options.maxIterations) {
        stopReason = "max-iterations";
        completedAt = record.completedAt;
        break;
      }

      input.logger.step("preparing next iteration with failure context");
    }

    await saveCheckpoint({
      storage,
      runId,
      input,
      iterations,
      stopReason,
    });
  }

  await saveCheckpoint({
    storage,
    runId,
    input,
    iterations,
    stopReason,
  });

  await telemetry.emit({
    type: "run-stop",
    data: {
      reason: stopReason,
      iterationCount: iterations.length,
    },
  });

  input.logger.info(
    `run ${runId} completed with reason=${stopReason} iterations=${iterations.length}`,
  );

  return {
    runId,
    stopReason,
    objective: input.options.objective,
    iterations,
    startedAt,
    completedAt,
  };
}

function planNextAction(
  options: AgentOptions,
  failures: FailureInfo[],
): AgentActionProposal {
  if (failures.length > 0) {
    return {
      type: "model-run",
      detail: `Generate targeted fixes for ${failures.length} test failure(s) in module ${options.moduleName}`,
    };
  }

  return {
    type: "file-write",
    detail: `Generate or update tests for module ${options.moduleName} using ${options.model}`,
  };
}

async function executeIteration(
  input: RunAgentLoopInput,
  moduleName: string,
  loopContext: AgentLoopContext,
): Promise<import("../types/index.js").FileWriteResult> {
  const legacyOptions: GenerateTestOptions = {
    model: input.options.model,
    dryRun: input.options.dryRun,
    verbose: input.options.verbose,
    timeoutMs: input.options.timeoutMs,
    authStrategy: input.options.authStrategy,
  };

  return generateTests({
    projectRoot: input.projectRoot,
    moduleName,
    options: legacyOptions,
    logger: input.logger,
    objective: input.options.objective,
    loopContext,
  });
}

function hasRepeatedFailure(failures: FailureInfo[]): boolean {
  const seen = new Map<string, number>();

  for (const failure of failures) {
    const count = (seen.get(failure.fingerprint) ?? 0) + 1;
    seen.set(failure.fingerprint, count);
    if (count >= 3) {
      return true;
    }
  }

  return false;
}

async function saveCheckpoint(input: {
  storage: SessionStorage;
  runId: string;
  iterations: AgentIterationRecord[];
  stopReason?: AgentStopReason;
  input: RunAgentLoopInput;
}): Promise<void> {
  const now = new Date().toISOString();
  const checkpoint: SessionCheckpoint = {
    runId: input.runId,
    moduleName: input.input.options.moduleName,
    objective: input.input.options.objective,
    latestIteration:
      input.iterations.length > 0
        ? input.iterations[input.iterations.length - 1].iteration
        : 0,
    iterations: input.iterations,
    stopReason: input.stopReason,
    createdAt: now,
    updatedAt: now,
  };

  await input.storage.saveCheckpoint(checkpoint);
}
