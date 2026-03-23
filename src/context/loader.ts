import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import type { ContextBundle, ContextFile, LogLike } from "../types/index.js";
import { scanRelevantFiles } from "./fileScanner.js";

const DEFAULT_MAX_CONTEXT_BYTES = 180_000;
const DEFAULT_MAX_FILE_BYTES = 40_000;

interface LoadContextInput {
  projectRoot: string;
  moduleName: string;
  logger: LogLike;
}

export async function loadContext(
  input: LoadContextInput,
): Promise<ContextBundle> {
  const moduleSlug = slugifyModuleName(input.moduleName);
  const docsRoot = join(input.projectRoot, "docs");

  input.logger.step("loading spec and testing guidelines");

  const specCandidates = [
    join(docsRoot, `${moduleSlug}.md`),
    join(docsRoot, `${moduleSlug}.spec.md`),
    join(docsRoot, "specs", `${moduleSlug}.md`),
    join(docsRoot, "specs", `${moduleSlug}.spec.md`),
  ];

  const guidelineCandidates = [
    join(docsRoot, "testing-guidelines.md"),
    join(docsRoot, "guidelines", "testing.md"),
    join(docsRoot, "guidelines", "tests.md"),
  ];

  const specFiles = await loadFirstExisting(
    specCandidates,
    input.projectRoot,
    DEFAULT_MAX_FILE_BYTES,
  );
  const guidelineFiles = await loadFirstExisting(
    guidelineCandidates,
    input.projectRoot,
    DEFAULT_MAX_FILE_BYTES,
  );

  if (specFiles.length === 0) {
    throw new Error(`Missing spec in docs for module ${moduleSlug}`);
  }

  if (guidelineFiles.length === 0) {
    throw new Error("Missing testing guidelines in docs");
  }

  input.logger.step("scanning relevant source files");
  const sourceFiles = await scanRelevantFiles({
    rootDir: input.projectRoot,
    moduleSlug,
    maxFiles: 12,
    maxBytes: DEFAULT_MAX_CONTEXT_BYTES,
    maxBytesPerFile: DEFAULT_MAX_FILE_BYTES,
  });

  const framework = await detectTestFramework(input.projectRoot);

  return {
    moduleName: input.moduleName,
    moduleSlug,
    specFiles,
    guidelineFiles,
    sourceFiles,
    testFramework: framework,
  };
}

async function loadFirstExisting(
  candidates: string[],
  projectRoot: string,
  maxBytesPerFile: number,
): Promise<ContextFile[]> {
  for (const path of candidates) {
    try {
      let content = await readFile(path, "utf8");
      let truncated = false;
      if (Buffer.byteLength(content, "utf8") > maxBytesPerFile) {
        content = Buffer.from(content, "utf8")
          .subarray(0, maxBytesPerFile)
          .toString("utf8");
        truncated = true;
      }

      return [
        {
          path: relative(projectRoot, path),
          content,
          truncated,
        },
      ];
    } catch {
      continue;
    }
  }

  return [];
}

async function detectTestFramework(
  projectRoot: string,
): Promise<"jest" | "vitest" | "unknown"> {
  try {
    const pkgRaw = await readFile(join(projectRoot, "package.json"), "utf8");
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    const deps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
    };

    if (deps.vitest) {
      return "vitest";
    }

    if (deps.jest || deps["@jest/globals"]) {
      return "jest";
    }
  } catch {
    return "unknown";
  }

  return "unknown";
}

export function slugifyModuleName(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}
