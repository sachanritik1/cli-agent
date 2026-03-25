import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { LogLike } from "../types/index.js";

interface SearchInput {
  projectRoot: string;
  moduleName: string;
  query: string;
  logger: LogLike;
}

export async function searchLocalDocs(input: SearchInput): Promise<string[]> {
  const docsRoot = join(input.projectRoot, "docs");
  const candidates = [
    join(docsRoot, `${input.moduleName}.md`),
    join(docsRoot, `${input.moduleName}.spec.md`),
    join(docsRoot, "testing-guidelines.md"),
  ];

  const snippets: string[] = [];

  for (const path of candidates) {
    try {
      const content = await readFile(path, "utf8");
      if (content.toLowerCase().includes(input.query.toLowerCase())) {
        snippets.push(`DOC ${path}: ${extractSnippet(content, input.query)}`);
      }
    } catch {
      continue;
    }
  }

  input.logger.debug(`local doc search returned ${snippets.length} snippets`);
  return snippets.slice(0, 5);
}

export async function searchWebDisabledNotice(): Promise<string> {
  return "Web search requested but no runtime web provider is configured for this CLI build.";
}

function extractSnippet(content: string, query: string): string {
  const lower = content.toLowerCase();
  const q = query.toLowerCase();
  const index = lower.indexOf(q);
  if (index < 0) {
    return content.slice(0, 220).replace(/\s+/g, " ");
  }

  const start = Math.max(0, index - 80);
  const end = Math.min(content.length, index + q.length + 140);
  return content.slice(start, end).replace(/\s+/g, " ");
}
