import type { LogLike } from "../types/index.js";

export class Logger implements LogLike {
  constructor(private readonly verbose: boolean) {}

  step(message: string): void {
    console.log(`[generate-test] ${message}`);
  }

  info(message: string): void {
    console.log(`[info] ${message}`);
  }

  debug(message: string): void {
    if (this.verbose) {
      console.log(`[debug] ${message}`);
    }
  }

  error(message: string): void {
    console.error(`[error] ${message}`);
  }
}
