import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { EntitlementResult, LogLike, ModelName } from "../types/index.js";
import { checkCliInstalled } from "../utils/process.js";

interface VerifyEntitlementInput {
  model: ModelName;
  logger: LogLike;
}

export async function verifyEntitlement(
  input: VerifyEntitlementInput,
): Promise<EntitlementResult> {
  if (input.model === "claude") {
    return verifyClaudeEntitlement(input.logger);
  }

  return verifyCodexEntitlement(input.logger);
}

async function verifyClaudeEntitlement(
  logger: LogLike,
): Promise<EntitlementResult> {
  const installed = await checkCliInstalled("claude");
  if (!installed) {
    return {
      allowed: false,
      reason:
        "Claude tooling is unavailable. Install Claude CLI/SDK tooling first.",
    };
  }

  const sdk = await import("@anthropic-ai/claude-agent-sdk");
  const query = typeof sdk.query === "function" ? sdk.query : undefined;

  if (!query) {
    return {
      allowed: false,
      reason: "Claude SDK is installed but query() export is unavailable.",
    };
  }

  try {
    const q = query({
      prompt: "Return exactly: ok",
      options: {
        maxTurns: 1,
        permissionMode: "plan",
        allowedTools: [],
      },
    });

    const accountInfo =
      typeof q.accountInfo === "function" ? await q.accountInfo() : undefined;

    q.close?.();

    if (!accountInfo) {
      return {
        allowed: false,
        reason:
          "Claude account information could not be resolved from local auth context.",
      };
    }

    logger.debug(
      `claude auth detected provider=${accountInfo.apiProvider ?? "unknown"} subscription=${accountInfo.subscriptionType ?? "unknown"}`,
    );

    return {
      allowed: true,
      account: {
        provider: "claude",
        email: accountInfo.email,
        subscriptionType: accountInfo.subscriptionType,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return {
      allowed: false,
      reason: `Claude local auth validation failed: ${message}`,
    };
  }
}

async function verifyCodexEntitlement(
  logger: LogLike,
): Promise<EntitlementResult> {
  const installed = await checkCliInstalled("codex");
  if (!installed) {
    return {
      allowed: false,
      reason: "Codex CLI is unavailable in PATH.",
    };
  }

  const hasAuthMaterial = await hasAnyPath([
    join(homedir(), ".codex", "auth.json"),
    join(homedir(), ".codex", "credentials.json"),
    join(homedir(), ".config", "codex", "auth.json"),
    join(homedir(), ".config", "codex", "credentials.json"),
  ]);

  if (!hasAuthMaterial) {
    return {
      allowed: false,
      reason:
        "Codex local auth could not be found. Sign in to codex first so existing subscriptions can be reused.",
    };
  }

  logger.debug("codex local auth material detected");

  return {
    allowed: true,
    account: {
      provider: "codex",
    },
  };
}

async function hasAnyPath(paths: string[]): Promise<boolean> {
  for (const path of paths) {
    try {
      await access(path);
      return true;
    } catch {
      continue;
    }
  }

  return false;
}
