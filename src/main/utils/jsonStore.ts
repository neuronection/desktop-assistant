import { randomUUID } from 'node:crypto';
import { chmod, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const writeQueues = new Map<string, Promise<void>>();

export type JsonReadResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'missing' }
  | { status: 'corrupt'; error: string; backupPath?: string }
  | { status: 'error'; error: string };

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Atomic JSON write under a per-file queue: temp file in the same directory,
 * fsync, then rename over the target. Concurrent saves serialize instead of
 * interleaving/torn-writing; crash leaves the previous complete file.
 */
export function writeJsonAtomic(path: string, value: unknown, options: { mode?: number } = {}): Promise<void> {
  const run = async (): Promise<void> => {
    await mkdir(dirname(path), { recursive: true });
    const temp = join(dirname(path), `.${process.pid}-${randomUUID()}.tmp`);
    const payload = JSON.stringify(value, null, 2);
    let handle: Awaited<ReturnType<typeof open>> | null = null;
    try {
      handle = await open(temp, 'wx', options.mode ?? 0o600);
      await handle.writeFile(payload, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      if (options.mode !== undefined && process.platform !== 'win32') {
        await chmod(temp, options.mode);
      }
      await rename(temp, path);
      if (options.mode !== undefined && process.platform !== 'win32') {
        await chmod(path, options.mode).catch(() => undefined);
      }
    } catch (error) {
      if (handle) {
        await handle.close().catch(() => undefined);
      }
      await rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
  };
  const tail = writeQueues.get(path) ?? Promise.resolve();
  const current = tail.then(run, run);
  writeQueues.set(
    path,
    current.then(
      () => undefined,
      () => undefined
    )
  );
  return current;
}

export function quarantineFile(path: string, now: number = Date.now()): Promise<string | undefined> {
  const backupPath = `${path}.corrupt-${now}`;
  return rename(path, backupPath).then(
    () => backupPath,
    () => undefined
  );
}

/**
 * Strict JSON read. Missing is distinct from corrupt/read error; corrupt files
 * are quarantined (never silently overwritten by the next save).
 */
export async function readJsonFile<T>(
  path: string,
  options: { quarantine?: boolean; isValid?: (value: unknown) => boolean; now?: number } = {}
): Promise<JsonReadResult<T>> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return { status: 'missing' };
    }
    return { status: 'error', error: errorMessage(error) };
  }
  try {
    const value: unknown = JSON.parse(text);
    if (options.isValid && !options.isValid(value)) {
      const backupPath = options.quarantine === false ? undefined : await quarantineFile(path, options.now);
      return { status: 'corrupt', error: 'JSON value has an unexpected shape', ...(backupPath ? { backupPath } : {}) };
    }
    return { status: 'ok', value: value as T };
  } catch (error) {
    const backupPath = options.quarantine === false ? undefined : await quarantineFile(path, options.now);
    return { status: 'corrupt', error: errorMessage(error), ...(backupPath ? { backupPath } : {}) };
  }
}
