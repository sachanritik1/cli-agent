export type ModelName = "claude" | "codex";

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
