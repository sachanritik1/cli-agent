import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, normalize } from "node:path";
import type {
  FileCheckpointEntry,
  FileWriteResult,
  GeneratedTestPayload,
  LogLike,
} from "../types/index.js";

interface FileWriterInput {
  projectRoot: string;
  moduleSlug: string;
  payload: GeneratedTestPayload;
  dryRun: boolean;
  logger: LogLike;
}

export async function writeGeneratedTests(
  input: FileWriterInput,
): Promise<FileWriteResult> {
  const testsRoot = join(
    input.projectRoot,
    "src",
    "modules",
    input.moduleSlug,
    "__tests__",
  );
  await mkdir(testsRoot, { recursive: true });

  const checkpointEntries: FileCheckpointEntry[] = [];
  const writtenPaths: string[] = [];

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

    checkpointEntries.push(await snapshotFile(targetPath));

    await mkdir(targetDir, { recursive: true });
    const tempPath = join(
      targetDir,
      `.${basename(targetPath)}.tmp-${Date.now()}`,
    );
    await writeFile(tempPath, item.content, "utf8");
    await rename(tempPath, targetPath);
    writtenPaths.push(targetPath);
    input.logger.info(`wrote ${targetPath}`);
  }

  return {
    writtenPaths,
    checkpointEntries,
  };
}

export async function rollbackGeneratedTests(
  entries: FileCheckpointEntry[],
  logger: LogLike,
): Promise<void> {
  for (const entry of entries) {
    if (!entry.existed) {
      await rm(entry.path, { force: true });
      logger.info(`rollback removed ${entry.path}`);
      continue;
    }

    await mkdir(dirname(entry.path), { recursive: true });
    await writeFile(entry.path, entry.previousContent ?? "", "utf8");
    logger.info(`rollback restored ${entry.path}`);
  }
}

async function snapshotFile(path: string): Promise<FileCheckpointEntry> {
  try {
    const previousContent = await readFile(path, "utf8");
    return {
      path,
      existed: true,
      previousContent,
    };
  } catch {
    return {
      path,
      existed: false,
    };
  }
}

function sanitizeRelativePath(value: string): string {
  const normalized = normalize(value).replace(/^([/\\])+/, "");
  if (!normalized || normalized.includes("..")) {
    throw new Error(`Invalid output path ${value}`);
  }
  return normalized;
}
