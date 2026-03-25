import type { LogLike, TelemetryEvent } from "../types/index.js";
import { SessionStorage } from "./sessionStorage.js";

interface TelemetryCollectorInput {
  runId: string;
  storage: SessionStorage;
  logger: LogLike;
}

export class TelemetryCollector {
  private readonly runId: string;
  private readonly storage: SessionStorage;
  private readonly logger: LogLike;

  constructor(input: TelemetryCollectorInput) {
    this.runId = input.runId;
    this.storage = input.storage;
    this.logger = input.logger;
  }

  async emit(
    event: Omit<TelemetryEvent, "runId" | "timestamp">,
  ): Promise<void> {
    const fullEvent: TelemetryEvent = {
      ...event,
      runId: this.runId,
      timestamp: new Date().toISOString(),
    };

    this.logger.debug(
      `[event:${fullEvent.type}] ${JSON.stringify(fullEvent.data)}`,
    );
    await this.storage.appendTelemetry(fullEvent);
  }
}
