import type { FileSnapshotService } from '@main/services/FileSnapshotService';
import { resolveConfinedWithinGrantedRoots } from '@main/ai/tools/policy';
import { register } from './register';
import { IPC } from '@shared/ipc/registry';

export interface FilesIpcDeps {
  fileSnapshots: FileSnapshotService;
  grantedRoots: () => string[];
}

export function registerFilesIpc(deps: FilesIpcDeps): void {
  const { fileSnapshots, grantedRoots } = deps;

  register(IPC['files:snapshots:list'], async () => {
    const roots = grantedRoots();
    return Promise.all(
      (await fileSnapshots.list()).map(async (row) => ({
        ...row,
        allowed: (await resolveConfinedWithinGrantedRoots(roots, row.path, { allowMissing: true })) !== null,
      }))
    );
  });

  register(IPC['files:snapshots:revert'], async (_event, id: string) => {
    const roots = grantedRoots();
    return fileSnapshots.revert(
      id,
      async (path) => (await resolveConfinedWithinGrantedRoots(roots, path, { allowMissing: true })) !== null
    );
  });
}
