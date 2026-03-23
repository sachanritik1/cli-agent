import { EventEmitter } from "node:events";
import type { NdjsonEvent } from "../types/index.js";

export class NdjsonStreamParser extends EventEmitter {
  private remainder = "";

  push(chunk: string): void {
    const merged = this.remainder + chunk;
    const lines = merged.split("\n");
    this.remainder = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      this.parseLine(trimmed);
    }
  }

  end(): void {
    const trailing = this.remainder.trim();
    if (trailing) {
      this.parseLine(trailing);
    }
    const event: NdjsonEvent = {
      type: "end",
      trailingBuffer: this.remainder,
    };
    this.emit("event", event);
    this.remainder = "";
  }

  private parseLine(rawLine: string): void {
    try {
      const parsed = JSON.parse(rawLine);
      const event: NdjsonEvent = {
        type: "message",
        message: parsed,
        rawLine,
      };
      this.emit("event", event);
      return;
    } catch (err) {
      const event: NdjsonEvent = {
        type: "parse-error",
        error:
          err instanceof Error ? err : new Error("Unknown JSON parse error"),
        rawLine,
      };
      this.emit("event", event);
    }
  }
}
