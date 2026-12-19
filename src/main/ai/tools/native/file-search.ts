import { readdir, readFile, realpath, stat } from 'fs/promises';
import { join } from 'path';
import { Worker } from 'worker_threads';
import { z } from 'zod';
import type { NativeToolDefinition, ToolExecContext } from '../types';
import { describeRootBreach, resolveConfinedWithinGrantedRoots } from '../policy';
import { globToRegex, matchesGlob } from '@shared/app-pack/policy';

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', '__pycache__',
  '.venv', 'venv', 'target', '.cache', 'coverage', '.idea', '.vscode',
]);
const MAX_FILES_SCANNED = 20_000;
const MAX_TREE_DEPTH = 32;
const SEARCH_TIME_BUDGET_MS = 10_000;
const GREP_MAX_FILE_BYTES = 1_000_000;
const GREP_MAX_MATCHES_PER_FILE = 20;
const GREP_LINE_CHAR_CAP = 200;
const GREP_REGEX_TIMEOUT_MS = 1_000;
const GREP_MAX_PATTERN_CHARS = 512;
const GREP_MAX_GLOB_CHARS = 256;

export interface ScanBudget {
  files: number;
  deadline: number;
  truncated: boolean;
}

export function newBudget(): ScanBudget {
  return { files: 0, deadline: Date.now() + SEARCH_TIME_BUDGET_MS, truncated: false };
}

function budgetSpent(budget: ScanBudget): boolean {
  return budget.truncated || budget.files >= MAX_FILES_SCANNED || Date.now() > budget.deadline;
}

/**
 * Iterative traversal of one granted root. Symlinked directories and
 * files are skipped entirely — a link is the one way a "confined"
 * search could read outside the granted roots. Junk directories from
 * SKIP_DIRS are pruned; every path is re-checked against the root.
 */
export async function walkRoot(
  root: string,
  visit: (absolute: string, relativePath: string) => void | Promise<void>,
  budget: ScanBudget
): Promise<void> {
  const stack: { absolute: string; relativePath: string; depth: number }[] = [
    { absolute: root, relativePath: '', depth: 0 },
  ];
  while (stack.length > 0) {
    if (budgetSpent(budget)) {
      budget.truncated = true;
      return;
    }
    const current = stack.pop() as { absolute: string; relativePath: string; depth: number };
    const entries = await readdir(current.absolute, { withFileTypes: true }).catch(() => null);
    if (!entries) {
      continue;
    }
    for (const entry of entries) {
      if (budgetSpent(budget)) {
        budget.truncated = true;
        return;
      }
      if (entry.isSymbolicLink()) {
        continue;
      }
      const relativePath = current.relativePath ? `${current.relativePath}/${entry.name}` : entry.name;
      const absolute = join(current.absolute, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || current.depth >= MAX_TREE_DEPTH) {
          continue;
        }
        stack.push({ absolute, relativePath, depth: current.depth + 1 });
      } else if (entry.isFile()) {
        budget.files += 1;
        await visit(absolute, relativePath);
      }
    }
  }
}

export { globToRegex, matchesGlob } from '@shared/app-pack/policy';

interface SearchArgs {
  pattern: string;
  root?: string;
  limit?: number;
}

async function resolveSearchRoots(args: SearchArgs, ctx: ToolExecContext): Promise<string[] | string> {
  const granted = ctx.grantedRoots ?? [];
  if (args.root !== undefined) {
    const resolved = await resolveConfinedWithinGrantedRoots(granted, args.root);
    if (resolved === null) {
      return `Error: ${describeRootBreach(args.root)}`;
    }
    return [resolved];
  }
  if (granted.length === 0) {
    return 'Error: no granted folder is available. Grant a folder in Settings → Tools to use file search.';
  }
  const canonical = await Promise.all(
    granted.map(async (root) => (await realpath(root).catch(() => null)) ?? root)
  );
  return canonical;
}

const findSchema = z.object({
  pattern: z
    .string()
    .min(1)
    .max(GREP_MAX_GLOB_CHARS)
    .describe('Glob pattern to match file names, e.g. "*.ts", "report*", "src/**/*.json". Matches the file name unless the pattern contains a slash.'),
  root: z
    .string()
    .max(2048)
    .optional()
    .describe('Optional folder (inside a granted root) to search instead of all granted roots.'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe('Maximum number of paths to return (default 50).'),
});

type FindArgs = z.infer<typeof findSchema>;

export const findFilesTool: NativeToolDefinition<FindArgs> = {
  name: 'find_files',
  description:
    'Find files by name inside the folders the user granted. Returns absolute paths you can pass to read_file. Common dependency folders (node_modules, .git, dist…) are skipped.',
  schema: findSchema,
  risk: 'read-only',
  category: 'files',
  pathArgs: ['root'],
  timeoutMs: 15_000,
  resultCharCap: 8_000,
  summarize: (args) => `Find files matching ${args.pattern}`,
  async exec(args, ctx) {
    const rootsOrError = await resolveSearchRoots(args, ctx);
    if (typeof rootsOrError === 'string') {
      return rootsOrError;
    }
    const limit = Math.min(200, Math.max(1, Math.round(args.limit ?? 50)));
    const regex = globToRegex(args.pattern);
    const globHasSlash = args.pattern.includes('/');
    const budget = newBudget();
    const matches: string[] = [];
    for (const root of rootsOrError) {
      await walkRoot(root, (absolute, relativePath) => {
        if (ctx.signal?.aborted) {
          budget.truncated = true;
          return;
        }
        if (matches.length < limit && matchesGlob(relativePath, regex, globHasSlash)) {
          matches.push(absolute);
        }
      }, budget);
      if (budget.truncated) {
        break;
      }
    }
    if (matches.length === 0) {
      return budget.truncated
        ? `No matches for '${args.pattern}' (search stopped early: too many files). Try a narrower pattern or root.`
        : `No matches for '${args.pattern}'.`;
    }
    const header = `${matches.length} match(es) for '${args.pattern}':`;
    const lines = [header, ...matches];
    if (budget.truncated) {
      lines.push('(search stopped early: time/file budget reached — results may be incomplete)');
    }
    return lines.join('\n');
  },
};

const GREP_WORKER_SOURCE = `
const { parentPort } = require('node:worker_threads');
let regex = null;
parentPort.on('message', (message) => {
  if (message.type === 'init') {
    try {
      regex = new RegExp(message.pattern, message.flags);
      parentPort.postMessage({ type: 'ready' });
    } catch (error) {
      parentPort.postMessage({ type: 'invalid', message: String(error && error.message ? error.message : error) });
    }
    return;
  }
  if (message.type === 'match') {
    const lines = [];
    const content = message.content;
    let lineStart = 0;
    let lineNo = 1;
    for (let index = 0; index <= content.length; index += 1) {
      if (index === content.length || content.charCodeAt(index) === 10) {
        const line = content.slice(lineStart, index);
        if (regex.test(line)) {
          lines.push([lineNo, line.trim().slice(0, message.lineCap)]);
          if (lines.length >= message.maxMatches) {
            break;
          }
        }
        lineNo += 1;
        lineStart = index + 1;
      }
    }
    parentPort.postMessage({ type: 'matches', id: message.id, lines });
  }
});
`;

class GrepWorker {
  private worker: Worker | null = null;
  private nextId = 0;

  async start(pattern: string, flags: string, timeoutMs: number): Promise<string | null> {
    this.worker = new Worker(GREP_WORKER_SOURCE, { eval: true });
    return new Promise((resolve) => {
      const worker = this.worker as Worker;
      const timer = setTimeout(() => {
        cleanup();
        resolve('Regular expression setup timed out.');
      }, timeoutMs);
      const onMessage = (message: { type?: string; message?: string }): void => {
        if (message.type === 'ready') {
          cleanup();
          resolve(null);
        } else if (message.type === 'invalid') {
          cleanup();
          resolve(`invalid regular expression (${String(message.message ?? '').slice(0, 120)}).`);
        }
      };
      const onError = (error: Error): void => {
        cleanup();
        resolve(`regular expression worker failed (${error.message.slice(0, 120)}).`);
      };
      const cleanup = (): void => {
        clearTimeout(timer);
        worker.off('message', onMessage);
        worker.off('error', onError);
      };
      worker.on('message', onMessage);
      worker.on('error', onError);
      worker.postMessage({ type: 'init', pattern, flags });
    });
  }

  async match(
    content: string,
    maxMatches: number,
    lineCap: number,
    timeoutMs: number
  ): Promise<{ lines: Array<[number, string]> } | { error: string }> {
    const worker = this.worker;
    if (!worker) {
      return { error: 'worker unavailable' };
    }
    const id = ++this.nextId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        cleanup();
        resolve({ error: 'timeout' });
      }, timeoutMs);
      const onMessage = (message: { type?: string; id?: number; lines?: Array<[number, string]> }): void => {
        if (message.type === 'matches' && message.id === id) {
          cleanup();
          resolve({ lines: message.lines ?? [] });
        }
      };
      const onError = (error: Error): void => {
        cleanup();
        resolve({ error: error.message.slice(0, 120) });
      };
      const cleanup = (): void => {
        clearTimeout(timer);
        worker.off('message', onMessage);
        worker.off('error', onError);
      };
      worker.on('message', onMessage);
      worker.on('error', onError);
      worker.postMessage({ type: 'match', id, content, maxMatches, lineCap });
    });
  }

  async terminate(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    if (worker) {
      await worker.terminate().catch(() => undefined);
    }
  }
}

const grepSchema = z.object({
  pattern: z
    .string()
    .min(1)
    .max(GREP_MAX_PATTERN_CHARS)
    .describe('Regular expression to search for inside file contents.'),
  root: z
    .string()
    .max(2048)
    .optional()
    .describe('Optional folder (inside a granted root) to search instead of all granted roots.'),
  glob: z
    .string()
    .max(GREP_MAX_GLOB_CHARS)
    .optional()
    .describe('Only search files whose name matches this glob, e.g. "*.md" or "*.py".'),
  caseSensitive: z
    .boolean()
    .optional()
    .describe('Match case exactly (default false).'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe('Maximum number of matching lines to return (default 80).'),
});

type GrepArgs = z.infer<typeof grepSchema>;

export const grepFilesTool: NativeToolDefinition<GrepArgs> = {
  name: 'grep_files',
  description:
    'Search file contents inside the folders the user granted with a regular expression. Returns path:line: text matches. Binary files and dependency folders (node_modules, .git, dist…) are skipped.',
  schema: grepSchema,
  risk: 'read-only',
  category: 'files',
  pathArgs: ['root'],
  timeoutMs: 15_000,
  resultCharCap: 12_000,
  summarize: (args) => `Grep /${args.pattern}/`,
  async exec(args, ctx) {
    const rootsOrError = await resolveSearchRoots(args, ctx);
    if (typeof rootsOrError === 'string') {
      return rootsOrError;
    }
    const limit = Math.min(200, Math.max(1, Math.round(args.limit ?? 80)));
    const fileRegex = args.glob ? globToRegex(args.glob) : null;
    const globHasSlash = Boolean(args.glob && args.glob.includes('/'));
    const budget = newBudget();
    const lines: string[] = [];
    let matchCount = 0;
    const worker = new GrepWorker();
    try {
      const initError = await worker.start(
        args.pattern,
        args.caseSensitive ? '' : 'i',
        GREP_REGEX_TIMEOUT_MS
      );
      if (initError) {
        return `Error: ${initError}`;
      }
      let workerFailed: string | null = null;
      for (const root of rootsOrError) {
        await walkRoot(root, async (absolute, relativePath) => {
          if (matchCount >= limit || workerFailed) {
            return;
          }
          if (ctx.signal?.aborted) {
            budget.truncated = true;
            return;
          }
          if (fileRegex && !matchesGlob(relativePath, fileRegex, globHasSlash)) {
            return;
          }
          const info = await stat(absolute).catch(() => null);
          if (!info || info.size > GREP_MAX_FILE_BYTES) {
            return;
          }
          const buffer = await readFile(absolute, { signal: ctx.signal }).catch(() => null);
          if (!buffer || buffer.subarray(0, 8000).includes(0)) {
            return;
          }
          const content = buffer.toString('utf-8');
          const remainingMs = Math.max(50, budget.deadline - Date.now());
          const result = await worker.match(
            content,
            Math.min(GREP_MAX_MATCHES_PER_FILE, limit - matchCount),
            GREP_LINE_CHAR_CAP,
            Math.min(GREP_REGEX_TIMEOUT_MS, remainingMs)
          );
          if ('error' in result) {
            workerFailed =
              result.error === 'timeout'
                ? 'regular expression timed out (possible catastrophic backtracking).'
                : `regular expression worker failed (${result.error}).`;
            return;
          }
          for (const [lineNo, text] of result.lines) {
            if (matchCount >= limit) {
              break;
            }
            matchCount += 1;
            lines.push(`${absolute}:${lineNo}: ${text}`);
          }
        }, budget);
        if (budget.truncated || matchCount >= limit || workerFailed) {
          break;
        }
      }
      if (workerFailed) {
        return `Error: ${workerFailed}`;
      }
    } finally {
      await worker.terminate();
    }
    if (matchCount === 0) {
      return budget.truncated
        ? `No matches for /${args.pattern}/ (search stopped early: too many files).`
        : `No matches for /${args.pattern}/.`;
    }
    const header = `${matchCount} matching line(s) for /${args.pattern}/:`;
    const out = [header, ...lines];
    if (budget.truncated) {
      out.push('(search stopped early: time/file budget reached — results may be incomplete)');
    }
    return out.join('\n');
  },
};
