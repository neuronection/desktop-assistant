import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';

export interface RunRootGateOptions {
  grantedRoots: () => string[];
  knownRunRoots: () => Promise<string[]>;
}

function samePath(left: string, right: string): boolean {
  const a = resolve(left);
  const b = resolve(right);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

async function canonical(path: string): Promise<string> {
  return (await realpath(path).catch(() => null)) ?? resolve(path);
}

/**
 * Main-side run-root authority for mini-app runs (DA-016): the renderer may
 * only name a folder the user picked in main's OS dialog, a folder already
 * granted to tools, or the root of an existing run.
 */
export function createRunRootGate(options: RunRootGateOptions) {
  const picked = new Set<string>();
  return {
    async grantPicked(root: string): Promise<void> {
      picked.add(await canonical(root));
    },
    forgetPicked(root: string): void {
      picked.delete(resolve(root));
    },
    clearForTests(): void {
      picked.clear();
    },
    async isAllowed(root: string): Promise<boolean> {
      const target = await canonical(root);
      if ([...picked].some((entry) => samePath(entry, target))) {
        return true;
      }
      const granted = await Promise.all(options.grantedRoots().map((entry) => canonical(entry)));
      if (granted.some((entry) => samePath(entry, target))) {
        return true;
      }
      const known = await options.knownRunRoots().catch(() => []);
      return known.some((entry) => samePath(entry, target));
    },
  };
}

export type RunRootGate = ReturnType<typeof createRunRootGate>;
