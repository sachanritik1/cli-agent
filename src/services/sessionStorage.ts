import {
  mkdir,
  readFile,
  writeFile,
  appendFile,
  readdir,
} from "node:fs/promises";
import { join } from "node:path";
import type { SessionCheckpoint, TelemetryEvent } from "../types/index.js";

interface SessionStorageInput {
  artifactsDir: string;
}

export class SessionStorage {
  private readonly artifactsDir: string;

  constructor(input: SessionStorageInput) {
    this.artifactsDir = input.artifactsDir;
  }

  async ensureReady(): Promise<void> {
    await mkdir(this.artifactsDir, { recursive: true });
  }

  async loadCheckpoint(runId: string): Promise<SessionCheckpoint | null> {
    try {
      const checkpointPath = this.getCheckpointPath(runId);
      const content = await readFile(checkpointPath, "utf8");
      return JSON.parse(content) as SessionCheckpoint;
    } catch {
      return null;
    }
  }

  async saveCheckpoint(checkpoint: SessionCheckpoint): Promise<void> {
    await this.ensureReady();
    const path = this.getCheckpointPath(checkpoint.runId);
    await writeFile(path, `${JSON.stringify(checkpoint, null, 2)}\n`, "utf8");
  }

  async appendTelemetry(event: TelemetryEvent): Promise<void> {
    await this.ensureReady();
    const telemetryPath = this.getTelemetryPath(event.runId);
    await appendFile(telemetryPath, `${JSON.stringify(event)}\n`, "utf8");
  }

  async listRuns(): Promise<string[]> {
    await this.ensureReady();
    const entries = await readdir(this.artifactsDir, { withFileTypes: true });
    return entries
      .filter(
        (entry) => entry.isFile() && entry.name.endsWith(".checkpoint.json"),
      )
      .map((entry) => entry.name.replace(/\.checkpoint\.json$/, ""));
  }

  private getCheckpointPath(runId: string): string {
    return join(this.artifactsDir, `${runId}.checkpoint.json`);
  }

  private getTelemetryPath(runId: string): string {
    return join(this.artifactsDir, `${runId}.events.jsonl`);
  }
}
