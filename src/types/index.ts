export type ModelName = "claude" | "codex";

export type PermissionPolicy = "ask" | "auto-safe" | "deny";

export type AgentLoopState =
  | "planning"
  | "executing"
  | "analyzing"
  | "deciding"
  | "done";

export type AgentStopReason =
  | "success"
  | "max-iterations"
  | "permission-denied"
  | "repeated-failure"
  | "error";

export type AgentActionType =
  | "model-run"
  | "file-write"
  | "shell-exec"
  | "search-web";

export type FailureCategory =
  | "syntax"
  | "assertion"
  | "runtime"
  | "missing"
  | "environment"
  | "timeout"
  | "unknown";

export interface AgentOptions {
  objective: string;
  moduleName: string;
  model: ModelName;
  dryRun: boolean;
  verbose: boolean;
  timeoutMs: number;
  maxIterations: number;
  permissionPolicy: PermissionPolicy;
  testCommand?: string;
  resumeRunId?: string;
  enableWebSearch: boolean;
  artifactsDir: string;
  rollbackOnAbort: boolean;
  authStrategy: "existing-user-subscription";
}

export interface AgentActionProposal {
  type: AgentActionType;
  detail: string;
}

export interface AgentPermissionDecision {
  approved: boolean;
  reason?: string;
}

export interface AgentIterationRecord {
  iteration: number;
  state: AgentLoopState;
  action: AgentActionProposal;
  startedAt: string;
  completedAt?: string;
  success?: boolean;
  notes?: string;
}

export interface AgentRunSummary {
  runId: string;
  stopReason: AgentStopReason;
  objective: string;
  iterations: AgentIterationRecord[];
  startedAt: string;
  completedAt: string;
}

export interface AgentLoopContext {
  previousFailures: FailureInfo[];
  previousAttemptSummaries: string[];
  latestTestResult?: TestRunResult;
}

export interface FailureInfo {
  category: FailureCategory;
  message: string;
  file?: string;
  line?: number;
  suggestion?: string;
  fingerprint: string;
}

export interface TestRunResult {
  command: string;
  exitCode: number;
  passed: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  failures: FailureInfo[];
}

export interface TelemetryEvent {
  timestamp: string;
  runId: string;
  iteration?: number;
  type:
    | "run-start"
    | "action-proposed"
    | "permission-decision"
    | "model-output"
    | "test-result"
    | "failure-classified"
    | "checkpoint-saved"
    | "rollback-applied"
    | "run-stop";
  data: Record<string, unknown>;
}

export interface GenerateTestOptions {
  model: ModelName;
  dryRun: boolean;
  verbose: boolean;
  timeoutMs: number;
  authStrategy: "existing-user-subscription";
}

export interface EntitlementResult {
  allowed: boolean;
  reason?: string;
  account?: {
    provider: "claude" | "codex";
    email?: string;
    subscriptionType?: string;
  };
}

export interface ContextFile {
  path: string;
  content: string;
  truncated: boolean;
}

export interface ContextBundle {
  moduleName: string;
  moduleSlug: string;
  specFiles: ContextFile[];
  guidelineFiles: ContextFile[];
  sourceFiles: ContextFile[];
  testFramework: "jest" | "vitest" | "unknown";
}

export interface GeneratedFile {
  path: string;
  content: string;
}

export interface GeneratedTestPayload {
  files: GeneratedFile[];
}

export interface FileCheckpointEntry {
  path: string;
  existed: boolean;
  previousContent?: string;
}

export interface FileWriteResult {
  writtenPaths: string[];
  checkpointEntries: FileCheckpointEntry[];
}

export interface RunnerRequest {
  requestId: string;
  prompt: string;
  timeoutMs: number;
}

export interface RunnerOutput {
  requestId: string;
  rawMessages: unknown[];
  textFragments: string[];
  stderr: string[];
}

export interface SessionCheckpoint {
  runId: string;
  moduleName: string;
  objective: string;
  latestIteration: number;
  iterations: AgentIterationRecord[];
  stopReason?: AgentStopReason;
  createdAt: string;
  updatedAt: string;
}

export interface ProcessSessionConfig {
  key: string;
  command: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  idleTtlMs: number;
}

export interface NdjsonMessageEvent {
  type: "message";
  message: unknown;
  rawLine: string;
}

export interface NdjsonParseErrorEvent {
  type: "parse-error";
  error: Error;
  rawLine: string;
}

export interface NdjsonEndEvent {
  type: "end";
  trailingBuffer?: string;
}

export type NdjsonEvent =
  | NdjsonMessageEvent
  | NdjsonParseErrorEvent
  | NdjsonEndEvent;

export interface LogLike {
  step(message: string): void;
  info(message: string): void;
  debug(message: string): void;
  error(message: string): void;
}
