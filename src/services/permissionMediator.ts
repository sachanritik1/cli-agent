import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import type {
  AgentActionProposal,
  AgentPermissionDecision,
  LogLike,
  PermissionPolicy,
} from "../types/index.js";

interface PermissionCheckInput {
  policy: PermissionPolicy;
  action: AgentActionProposal;
  logger: LogLike;
}

export async function checkPermission(
  inputValue: PermissionCheckInput,
): Promise<AgentPermissionDecision> {
  if (inputValue.policy === "deny") {
    return {
      approved: false,
      reason: "Policy denied this action.",
    };
  }

  if (inputValue.policy === "auto-safe") {
    const approved = inputValue.action.type === "model-run";
    return {
      approved,
      reason: approved
        ? "Auto-approved safe action."
        : "Needs explicit approval.",
    };
  }

  return askForApproval(inputValue.action, inputValue.logger);
}

async function askForApproval(
  action: AgentActionProposal,
  logger: LogLike,
): Promise<AgentPermissionDecision> {
  logger.step(`approval required: ${action.type} - ${action.detail}`);

  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question("Approve action? (y/N): ");
    const approved = answer.trim().toLowerCase() === "y";

    return {
      approved,
      reason: approved ? "Approved by user." : "Denied by user.",
    };
  } finally {
    rl.close();
  }
}
