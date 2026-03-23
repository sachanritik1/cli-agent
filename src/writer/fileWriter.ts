import { mkdir, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join, normalize } from "node:path";
import type { GeneratedTestPayload, LogLike } from "../types/index.js";

interface FileWriterInput {
  projectRoot: string;
  moduleSlug: string;
  payload: GeneratedTestPayload;
  dryRun: boolean;
  logger: LogLike;
}

export async function writeGeneratedTests(
  input: FileWriterInput,
): Promise<void> {
  const testsRoot = join(
    input.projectRoot,
    "src",
    "modules",
    input.moduleSlug,
    "__tests__",
  );
  await mkdir(testsRoot, { recursive: true });

  for (const item of input.payload.files) {
    const safeRelative = sanitizeRelativePath(item.path);
    const targetPath = join(testsRoot, safeRelative);
    const targetDir = dirname(targetPath);

    if (!targetPath.startsWith(testsRoot)) {
      throw new Error(`Refusing to write outside tests root: ${item.path}`);
    }

    if (input.dryRun) {
      input.logger.info(
        `dry-run write ${targetPath} (${item.content.length} bytes)`,
      );
      continue;
    }

    await mkdir(targetDir, { recursive: true });
    const tempPath = join(
      targetDir,
      `.${basename(targetPath)}.tmp-${Date.now()}`,
    );
    await writeFile(tempPath, item.content, "utf8");
    await rename(tempPath, targetPath);
    input.logger.info(`wrote ${targetPath}`);
  }
}

function sanitizeRelativePath(value: string): string {
  const normalized = normalize(value).replace(/^([/\\])+/, "");
  if (!normalized || normalized.includes("..")) {
    throw new Error(`Invalid output path ${value}`);
  }
  return normalized;
}
