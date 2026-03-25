import type { FailureCategory, FailureInfo } from "../types/index.js";

export function classifyTestFailures(
  stdout: string,
  stderr: string,
): FailureInfo[] {
  const lines = `${stdout}\n${stderr}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-300);

  const failures: FailureInfo[] = [];

  for (const line of lines) {
    const categorized = classifyLine(line);
    if (!categorized) {
      continue;
    }

    const fileLine = extractFileLine(line);
    const fingerprint = `${categorized.category}:${line.slice(0, 160)}`;
    failures.push({
      category: categorized.category,
      message: line,
      file: fileLine?.file,
      line: fileLine?.line,
      suggestion: categorized.suggestion,
      fingerprint,
    });
  }

  if (failures.length === 0 && lines.length > 0) {
    const fallback = lines[lines.length - 1];
    failures.push({
      category: "unknown",
      message: fallback,
      suggestion:
        "Inspect test output and adjust implementation or test assertions.",
      fingerprint: `unknown:${fallback.slice(0, 160)}`,
    });
  }

  return dedupeByFingerprint(failures);
}

function classifyLine(
  line: string,
): { category: FailureCategory; suggestion: string } | undefined {
  const lower = line.toLowerCase();

  if (/(cannot find module|module not found|is not defined)/i.test(line)) {
    return {
      category: "missing",
      suggestion:
        "Create or import the missing module/symbol and update references.",
    };
  }

  if (
    /(expected:|received:|toequal|tomatch|assertionerror|expect\()/i.test(line)
  ) {
    return {
      category: "assertion",
      suggestion:
        "Align assertions with actual behavior or fix the underlying logic.",
    };
  }

  if (/(syntaxerror|ts\d{4}|unexpected token|parsing error)/i.test(line)) {
    return {
      category: "syntax",
      suggestion:
        "Fix syntax or typing issues near the reported file and line.",
    };
  }

  if (
    /(typeerror|referenceerror|rangeerror|runtime error|thrown:)/i.test(line)
  ) {
    return {
      category: "runtime",
      suggestion: "Guard null/undefined paths and verify runtime assumptions.",
    };
  }

  if (/(timeout|timed out|exceeded timeout|jest did not exit)/i.test(line)) {
    return {
      category: "timeout",
      suggestion:
        "Reduce test runtime, mock expensive calls, or fix hanging async work.",
    };
  }

  if (
    /(enoent|eacces|permission denied|environment variable|port .* in use|command not found)/i.test(
      lower,
    )
  ) {
    return {
      category: "environment",
      suggestion:
        "Fix environment configuration, prerequisites, or command setup.",
    };
  }

  return undefined;
}

function extractFileLine(
  line: string,
): { file: string; line: number } | undefined {
  const match = line.match(/([\w./\\-]+\.[jt]sx?):(\d+)(?::\d+)?/);
  if (!match) {
    return undefined;
  }

  const lineNumber = Number(match[2]);
  if (!Number.isFinite(lineNumber)) {
    return undefined;
  }

  return {
    file: match[1],
    line: lineNumber,
  };
}

function dedupeByFingerprint(values: FailureInfo[]): FailureInfo[] {
  const seen = new Set<string>();
  const output: FailureInfo[] = [];

  for (const value of values) {
    if (seen.has(value.fingerprint)) {
      continue;
    }
    seen.add(value.fingerprint);
    output.push(value);
  }

  return output;
}
