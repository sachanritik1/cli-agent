import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import type { ContextFile } from "../types/index.js";

const ALLOWED_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
]);

interface ScannerInput {
  rootDir: string;
  moduleSlug: string;
  maxFiles: number;
  maxBytes: number;
  maxBytesPerFile: number;
}

export async function scanRelevantFiles(
  input: ScannerInput,
): Promise<ContextFile[]> {
  const discovered: Array<{ path: string; score: number; size: number }> = [];
  const srcRoot = join(input.rootDir, "src");

  await walk(srcRoot, async (path) => {
    if (!hasAllowedExtension(path)) {
      return;
    }
    if (
      path.includes("__tests__") ||
      path.endsWith(".spec.ts") ||
      path.endsWith(".test.ts")
    ) {
      return;
    }

    const rel = relative(input.rootDir, path);
    const score = relevanceScore(rel, input.moduleSlug);
    if (score <= 0) {
      return;
    }

    const fileStat = await stat(path);
    discovered.push({ path, score, size: fileStat.size });
  });

  discovered.sort((a, b) => b.score - a.score || a.size - b.size);

  let budget = input.maxBytes;
  const output: ContextFile[] = [];

  for (const file of discovered) {
    if (output.length >= input.maxFiles || budget <= 0) {
      break;
    }

    const raw = await readFile(file.path, "utf8");
    let content = raw;
    let truncated = false;

    if (Buffer.byteLength(content, "utf8") > input.maxBytesPerFile) {
      content = trimToBytes(content, input.maxBytesPerFile);
      truncated = true;
    }

    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > budget) {
      content = trimToBytes(content, budget);
      truncated = true;
    }

    const finalBytes = Buffer.byteLength(content, "utf8");
    if (finalBytes <= 0) {
      continue;
    }

    output.push({
      path: relative(input.rootDir, file.path),
      content,
      truncated,
    });

    budget -= finalBytes;
  }

  return output;
}

async function walk(
  dir: string,
  onFile: (path: string) => Promise<void>,
): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === "node_modules" ||
        entry.name === "dist" ||
        entry.name.startsWith(".")
      ) {
        continue;
      }
      await walk(abs, onFile);
      continue;
    }

    if (entry.isFile()) {
      await onFile(abs);
    }
  }
}

function hasAllowedExtension(path: string): boolean {
  for (const ext of ALLOWED_EXTENSIONS) {
    if (path.endsWith(ext)) {
      return true;
    }
  }
  return false;
}

function relevanceScore(relPath: string, moduleSlug: string): number {
  const lower = relPath.toLowerCase();
  const moduleLower = moduleSlug.toLowerCase();

  if (!lower.includes(moduleLower)) {
    return 0;
  }

  let score = 10;
  if (lower.includes(`/modules/${moduleLower}/`)) {
    score += 50;
  }
  if (lower.endsWith("index.ts")) {
    score += 5;
  }
  if (lower.includes("service")) {
    score += 8;
  }
  return score;
}

function trimToBytes(content: string, maxBytes: number): string {
  if (maxBytes <= 0) {
    return "";
  }
  const buffer = Buffer.from(content, "utf8");
  if (buffer.byteLength <= maxBytes) {
    return content;
  }
  return buffer.subarray(0, maxBytes).toString("utf8");
}
