import type { GeneratedTestPayload } from "../types/index.js";

export function parseGeneratedTests(
  rawMessages: unknown[],
  textFragments: string[],
): GeneratedTestPayload {
  for (const message of rawMessages) {
    if (isGeneratedPayload(message)) {
      return message;
    }

    if (
      isObject(message) &&
      isObject(message.result) &&
      isGeneratedPayload(message.result)
    ) {
      return message.result;
    }
  }

  const merged = textFragments.join("");
  const maybeJson = extractJsonObject(merged);
  if (!maybeJson) {
    throw new Error("Model output did not contain JSON payload");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(maybeJson);
  } catch {
    throw new Error("Model output contained invalid JSON");
  }

  if (!isGeneratedPayload(parsed)) {
    throw new Error("Model output JSON did not match expected schema");
  }

  return parsed;
}

export function validateGeneratedPayload(payload: GeneratedTestPayload): void {
  if (!Array.isArray(payload.files) || payload.files.length === 0) {
    throw new Error("Generated payload must include a non-empty files array");
  }

  for (const file of payload.files) {
    if (!file.path || typeof file.path !== "string") {
      throw new Error("Each generated file must contain a path");
    }

    if (
      !file.content ||
      typeof file.content !== "string" ||
      file.content.trim().length === 0
    ) {
      throw new Error(`Generated file ${file.path} has empty content`);
    }
  }
}

function extractJsonObject(value: string): string | null {
  const first = value.indexOf("{");
  const last = value.lastIndexOf("}");
  if (first < 0 || last < 0 || last <= first) {
    return null;
  }
  return value.slice(first, last + 1);
}

function isGeneratedPayload(value: unknown): value is GeneratedTestPayload {
  if (!isObject(value) || !Array.isArray(value.files)) {
    return false;
  }

  return value.files.every((entry) => {
    if (!isObject(entry)) {
      return false;
    }
    return typeof entry.path === "string" && typeof entry.content === "string";
  });
}

function isObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object";
}
