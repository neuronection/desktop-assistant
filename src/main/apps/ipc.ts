import { BrowserWindow, app } from 'electron';
import { register } from '@main/ipc/register';
import { IPC } from '@shared/ipc/registry';
import { join } from 'node:path';
import { PACK_LIMITS, isConsentEcho, type ImportMiniAppResult, type AddSourceResult, type ApplyUpdateResult, type InstallExtensionResult, type MiniAppSaveConfigResult, type MiniAppSetEnabledResult, type MiniAppSourcesState, type MiniAppsState, type MiniAppRunView, type MiniAppRunReportView, type MiniAppRunDiffView, type MiniAppExportFormat, type MiniAppLiveCardView, type MiniAppRunStats, type RestoreExtensionResult, type SourceSyncResult } from '@shared/app-pack';
import { joinWithinRoot, validateRunRoot, type PackFsEnv } from './capabilities/fs';
import { createRunRootGate } from './runRootGate';
import { nodePackFsDeps } from './capabilities/node-fs';
import { packDocPage, packDocs } from './docs';
import type { PackDocPageResult, PackDocsResult } from '@shared/app-pack';
import { exportRunReport } from './run/export';
import { replayRuleImpact } from './run/impact';
import type { MiniAppOverrideStatus, MiniAppRuleImpactView, MiniAppRunDirectoryView, MiniAppRunTreeView } from '@shared/app-pack';
import type { MiniAppStack } from './composition';

/** Every channel this module registers (the teardown list consumes this). */

/**
 * The mini-app IPC surface (plan 26): every `miniapps:*` handler in one
 * registrar, consuming the stack built in `composition.ts`. Handler
 * bodies validate argument shapes main-side (the renderer is untrusted)
 * and never re-implement domain logic.
 */
export interface MiniAppIpcOptions {
  grantedRoots?: () => string[];
  knownRunRoots?: () => Promise<string[]>;
}

async function confirmNativeConsent(
  event: { sender: unknown },
  actionLabel: 'Install' | 'Apply update',
  title: string,
  detail: string
): Promise<boolean> {
  const { dialog } = await import('electron');
  const window = BrowserWindow.fromWebContents(event.sender as never);
  const options = {
    type: 'question' as const,
    buttons: ['Cancel', actionLabel],
    defaultId: 0,
    cancelId: 0,
    title,
    message: title,
    detail,
  };
  const result = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options);
  return result.response === 1;
}

export function registerMiniAppIpc(
  stack: MiniAppStack,
  fsEnv: Parameters<typeof validateRunRoot>[1],
  options: MiniAppIpcOptions = {}
): void {
  const { registry, runService, proposalService } = stack;
  const runRootGate = createRunRootGate({
    grantedRoots: () => options.grantedRoots?.() ?? [],
    knownRunRoots: () => options.knownRunRoots?.() ?? Promise.resolve([]),
  });

  /** Bundled packs' on-disk root — the in-repo `src/packs` (dev) or the
   * packaged `resources/packs` copy (the sandbox-child dual resolution). */
  const bundledPacksBase = () =>
    app.isPackaged ? join(process.resourcesPath, 'packs') : join(app.getAppPath(), 'src', 'packs');

  register(IPC['miniapps:get-state'], async (): Promise<MiniAppsState> => {
    const state = registry.getState();
    const statuses = await stack.status.list('pack');
    const sources = await stack.sources.listState();
    return {
      ...state,
      packs: state.packs.map((pack) => {
        const install = sources.installs.find((candidate) => candidate.extensionId === pack.id);
        const instanceStatus = statuses.get(pack.id);
        return {
          ...pack,
          ...(instanceStatus ? { instanceStatus } : {}),
          ...(install ? { update: install.update } : {}),
        };
      }),
    };
  });

  register(IPC['miniapps:docs-tree'], async (_event, id: any): Promise<PackDocsResult> => {
    
    const installed = registry.getInstalled(id);
    if (!installed) {
      return { ok: false, error: 'Unknown pack.' };
    }
    return packDocs(installed, bundledPacksBase());
  });

  register(IPC['miniapps:docs-page'], async (_event, id: any, file: any): Promise<PackDocPageResult> => {
    
    
    const installed = registry.getInstalled(id);
    if (!installed) {
      return { ok: false, error: 'Unknown pack.' };
    }
    return packDocPage(installed, file, bundledPacksBase());
  });

  register(IPC['miniapps:import'], async (_event, json: any, _path: any): Promise<ImportMiniAppResult> => {
    return registry.importManifest(json, { kind: 'imported' });
  });

  register(IPC['miniapps:remove'], async (_event, id: any): Promise<boolean> => {
    
    const removed = await registry.remove(id);
    if (removed) {
      stack.windows.closeForPack(id, 'pack-removed');
      stack.sandbox.killPack(id);
    }
    return removed;
  });

  register(IPC['miniapps:set-enabled'], async (_event, id: any, enabled: any): Promise<MiniAppSetEnabledResult> => {
    
    
    const result = await registry.setEnabled(id as string | null, enabled);
    if (result.ok && !enabled) {
      if (id === null) {
        stack.windows.closeAll('kill-switch');
        for (const packId of stack.sandbox.livePacks()) {
          stack.sandbox.killPack(packId);
        }
      } else {
        stack.windows.closeForPack(id as string, 'pack-disabled');
        stack.sandbox.killPack(id as string);
      }
    }
    return result;
  });

  register(IPC['miniapps:save-config'], async (_event, id: any, values: any): Promise<MiniAppSaveConfigResult> => {
    
    return registry.saveConfig(id, values);
  });

  register(IPC['miniapps:pick-root'], async (event): Promise<{ ok: true; root: string } | { ok: false; error: string }> => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) {
      return { ok: false, error: 'No window.' };
    }
    const { dialog } = await import('electron');
    const picked = await dialog.showOpenDialog(window, { title: 'Choose a folder to assess', properties: ['openDirectory'] });
    if (picked.canceled || picked.filePaths.length === 0) {
      return { ok: false, error: 'cancelled' };
    }
    const validated = await validateRunRoot(picked.filePaths[0], fsEnv, nodePackFsDeps);
    if (!validated.ok) {
      return { ok: false, error: stack.formatError(validated.error) };
    }
    await runRootGate.grantPicked(validated.value.root);
    return { ok: true, root: validated.value.root };
  });

  register(IPC['miniapps:run-start'], async (_event, packId: any, rootPath: any, rawOptions: any): Promise<{ ok: true; runId: string } | { ok: false; error: string }> => {
    const validated = await validateRunRoot(rootPath, fsEnv, nodePackFsDeps);
    if (!validated.ok) {
      return { ok: false, error: stack.formatError(validated.error) };
    }
    if (!(await runRootGate.isAllowed(validated.value.root))) {
      return {
        ok: false,
        error: 'Run root was not chosen through the folder picker or granted in Settings → Tools.',
      };
    }
    const rawMax =
      typeof rawOptions === 'object' && rawOptions !== null && typeof (rawOptions as { maxModelCalls?: unknown }).maxModelCalls === 'number'
        ? (rawOptions as { maxModelCalls: number }).maxModelCalls
        : undefined;
    const maxModelCalls =
      rawMax !== undefined && Number.isFinite(rawMax) ? Math.max(0, Math.min(10_000, Math.round(rawMax))) : undefined;
    const started = await runService.start(packId, validated.value.root, maxModelCalls !== undefined ? { maxModelCalls } : {});
    if (!started.ok) {
      return { ok: false, error: stack.formatError(started.error) };
    }
    return { ok: true, runId: started.runId };
  });

  register(IPC['miniapps:run-cancel'], async (_event, runId: any): Promise<{ ok: true } | { ok: false; error: string }> => {
    
    const result = await runService.cancel(runId);
    return result.ok ? { ok: true } : { ok: false, error: stack.formatError(result.error) };
  });

  register(IPC['miniapps:run-resume'], async (_event, runId: any): Promise<{ ok: true } | { ok: false; error: string }> => {
    
    const result = await runService.resume(runId);
    return result.ok ? { ok: true } : { ok: false, error: stack.formatError(result.error) };
  });

  register(IPC['miniapps:runs-list'], async (_event, packId: any): Promise<MiniAppRunView[]> => {
    const scoped = typeof packId === 'string' && packId.length > 0 && packId.length <= 200 ? packId : undefined;
    const rows = await runService.recentRuns(scoped, 20);
    return rows.map(stack.runRowToView);
  });

  register(IPC['miniapps:run-report'], async (_event, runId: any): Promise<MiniAppRunReportView | null> => {
    
    return stack.buildReportView(runId);
  });

  register(IPC['miniapps:live-card'], async (_event, packId: any): Promise<MiniAppLiveCardView | null> => {
    
    return stack.buildLiveCardView(packId);
  });

  register(IPC['miniapps:run-stats'], async (_event, windowDays: any): Promise<MiniAppRunStats> => {
    const days = windowDays === 7 || windowDays === 30 ? windowDays : null;
    return stack.buildRunStats(days);
  });

  register(IPC['miniapps:run-export'], async (_event, runId: any, format: any): Promise<{ ok: true; text: string; fileName: string } | { ok: false; error: string }> => {
    
    if (format !== 'markdown' && format !== 'json' && format !== 'csv') {
      return { ok: false, error: 'Unknown export format.' };
    }
    const report = await stack.buildReportView(runId, 0);
    if (!report) {
      return { ok: false, error: 'Unknown run.' };
    }
    return {
      ok: true,
      text: exportRunReport(report, format as MiniAppExportFormat),
      fileName: `${report.run.packId}-${report.run.id}.${format === 'markdown' ? 'md' : format}`,
    };
  });

  register(IPC['miniapps:run-diff'], async (_event, runId: any): Promise<MiniAppRunDiffView | null> => {
    
    return stack.diffFor(runId);
  });

  register(IPC['miniapps:override-item'], async (_event, runId: any, relPath: any, verdict: any): Promise<{ ok: true } | { ok: false; error: string }> => {
    
    
    if (verdict !== 'keep' && verdict !== 'ask' && verdict !== 'candidate') {
      return { ok: false, error: 'Invalid verdict.' };
    }
    const applied = await runService.applyItemOverride(runId, relPath, verdict, 'override');
    return applied ? { ok: true } : { ok: false, error: 'Unknown run or item.' };
  });

  register(IPC['miniapps:exclude-item'], async (_event, runId: any, relPath: any): Promise<{ ok: true } | { ok: false; error: string }> => {
    
    
    const applied = await runService.applyItemOverride(runId, relPath, 'keep', 'exclude');
    return applied ? { ok: true } : { ok: false, error: 'Unknown run or item.' };
  });

  register(IPC['miniapps:override-items'],
    async (_event, runId: string, relPaths: string[], verdict: 'keep' | 'ask' | 'candidate', source?: 'override' | 'exclude'): Promise<{ results: MiniAppOverrideStatus[]; applied: number }> => {
      const resolvedSource: 'override' | 'exclude' = source ?? 'override';
      const results: MiniAppOverrideStatus[] = [];
      for (const relPath of relPaths) {
        const applied = await runService.applyItemOverride(runId, relPath, verdict, resolvedSource);
        results.push(applied ? { relPath, ok: true } : { relPath, ok: false, error: 'Unknown run or item.' });
      }
      return { results, applied: results.filter((entry) => entry.ok).length };
    }
  );

  register(IPC['miniapps:run-tree'], async (_event, runId: string): Promise<MiniAppRunTreeView | null> => {
    return runService.treeFor(runId);
  });

  register(IPC['miniapps:run-directory'],
    async (_event, runId: string, prefix: string, page: number, verdict?: 'keep' | 'ask' | 'candidate'): Promise<MiniAppRunDirectoryView | null> => {
      const listing = await runService.directoryItems(runId, prefix, page, verdict);
      if (!listing) {
        return null;
      }
      return {
        runId,
        prefix,
        page: listing.page,
        pageCount: listing.pageCount,
        totalMatching: listing.totalMatching,
        items: listing.items.map((item) => ({
          relPath: item.relPath,
          verdict: item.verdict,
          confidence: item.confidence,
          decidedBy: item.decidedBy,
          evidence: item.evidence,
        })),
      };
    }
  );

  register(IPC['miniapps:override-prefix'],
    async (_event, runId: string, prefix: string, verdict: 'keep' | 'ask' | 'candidate', source: 'override' | 'exclude', maxItems: number): Promise<{ applied: number; remaining: number } | null> => {
      return runService.applyPrefixOverride(runId, prefix, verdict, source, maxItems);
    }
  );

  register(IPC['miniapps:run-digest'], async (_event, runId: string): Promise<string | null> => {
    return runService.digestFor(runId);
  });

  register(IPC['miniapps:draft-rules'], async (_event, packId: string, intent: string): Promise<{ ok: true; globs: string[]; source: 'model' } | { ok: false; error: string }> => {
    return stack.draftRules(packId, intent);
  });

  register(IPC['miniapps:learn-rules'], async (_event, packId: string): Promise<{ ok: true; globs: string[]; source: 'pattern' | 'model' } | { ok: false; error: string }> => {
    return stack.learnRules(packId);
  });

  register(IPC['miniapps:reveal-item'], async (_event, runId: any, relPath: any): Promise<{ ok: true } | { ok: false; error: string }> => {
    
    const run = await runService.getRun(runId);
    if (!run) {
      return { ok: false, error: 'Unknown run.' };
    }
    const validated = await validateRunRoot(run.rootPath, fsEnv, nodePackFsDeps);
    if (!validated.ok) {
      return { ok: false, error: stack.formatError(validated.error) };
    }
    const joined = joinWithinRoot(validated.value.root, relPath);
    if (joined === null) {
      return { ok: false, error: 'Path escapes the run root.' };
    }
    const { stat } = await import('fs/promises');
    try {
      await stat(joined);
    } catch {
      return { ok: false, error: 'The file no longer exists.' };
    }
    const { shell } = await import('electron');
    shell.showItemInFolder(joined);
    return { ok: true };
  });

  register(IPC['miniapps:open-item'], async (_event, runId: any, relPath: any): Promise<{ ok: true } | { ok: false; error: string }> => {
    
    const run = await runService.getRun(runId);
    if (!run) {
      return { ok: false, error: 'Unknown run.' };
    }
    const validated = await validateRunRoot(run.rootPath, fsEnv, nodePackFsDeps);
    if (!validated.ok) {
      return { ok: false, error: stack.formatError(validated.error) };
    }
    const joined = joinWithinRoot(validated.value.root, relPath);
    if (joined === null) {
      return { ok: false, error: 'Path escapes the run root.' };
    }
    const { stat } = await import('fs/promises');
    const { EXECUTABLE_EXTENSIONS } = await import('@main/ai/tools/native/open-path');
    try {
      const info = await stat(joined);
      if (!info.isFile()) {
        return { ok: false, error: 'Not a file.' };
      }
      if ([...EXECUTABLE_EXTENSIONS].some((extension) => joined.toLowerCase().endsWith(extension))) {
        return { ok: false, error: 'Executables are refused.' };
      }
    } catch {
      return { ok: false, error: 'The file no longer exists.' };
    }
    const { shell } = await import('electron');
    const error = await shell.openPath(joined);
    if (error) {
      return { ok: false, error };
    }
    return { ok: true };
  });

  register(IPC['miniapps:arm-run'], async (_event, runId: any): Promise<{ ok: true; proposal: any } | { ok: false; error: string }> => {
    
    const run = await runService.getRun(runId);
    if (!run) {
      return { ok: false, error: 'Unknown run.' };
    }
    if (run.disallowArm) {
      return {
        ok: false,
        error: stack.formatError({ code: 'invalid', detail: { message: 'scheduled runs are report-only — arming is structurally unavailable to them' } }),
      };
    }
    const pack = registry.runnablePack(run.packId);
    if (!pack) {
      return { ok: false, error: 'Pack is not runnable.' };
    }
    const config = registry.getState().packs.find((candidate) => candidate.id === run.packId)?.configValues ?? {};
    const items = await runService.itemsOfRun(runId);
    const fs = await stack.openRunFs(run.rootPath);
    if (!fs) {
      return { ok: false, error: 'The run root is no longer accessible.' };
    }
    const armed = await proposalService.arm(pack, run, items, fs, config);
    if (!armed.ok) {
      return { ok: false, error: stack.formatError(armed.error) };
    }
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send('miniapps:proposal-event', { type: 'proposal:created', proposalId: armed.proposal.id, runId, packId: run.packId });
    }
    return { ok: true, proposal: armed.proposal };
  });

  register(IPC['miniapps:resolve-proposal'], async (_event, proposalId: any, approve: any): Promise<{ ok: true; outcome: any } | { ok: false; error: string }> => {
    
    
    const resolved = await proposalService.resolve(proposalId, approve);
    if (!resolved.ok) {
      return { ok: false, error: stack.formatError(resolved.error) };
    }
    if (!resolved.executed) {
      return { ok: true, outcome: null };
    }
    const outcome = await stack.executeProposal(proposalId);
    return { ok: true, outcome };
  });

  register(IPC['miniapps:abort-proposal'], (_event, proposalId: any): boolean => {
    
    proposalService.abort(proposalId);
    return true;
  });

  register(IPC['miniapps:restore-item'], async (_event, runId: any, relPath: any): Promise<{ ok: true; restoredPath: string } | { ok: false; error: string }> => {
    
    const result = await proposalService.restoreItem(runId, relPath);
    return result.ok ? { ok: true, restoredPath: result.restoredPath } : { ok: false, error: stack.formatError(result.error) };
  });

  register(IPC['miniapps:restore-quarantine-record'], async (_event, recordId: any): Promise<{ ok: true; restoredPath: string } | { ok: false; error: string }> => {
    
    return stack.restoreQuarantineRecord(recordId);
  });

  register(IPC['miniapps:restore-batch'], async (_event, proposalId: any): Promise<{ ok: true; restored: number } | { ok: false; error: string }> => {
    
    const result = await proposalService.restoreBatch(proposalId);
    return result.ok ? { ok: true, restored: result.restored } : { ok: false, error: stack.formatError(result.error) };
  });

  register(IPC['miniapps:restore-bundled'], async (): Promise<{ ok: true; installed: string[] } | { ok: false; error: string }> => {
    try {
      const installed = await stack.installBundled(true);
      return { ok: true, installed };
    } catch (error) {
      return { ok: false, error: String((error as Error)?.message ?? error) };
    }
  });

  register(IPC['miniapps:quarantine-list'], async (_event, packId: any): Promise<{ packId: string; records: { id: string; relPath: string; originPath: string; movedAt: number; restoredAt: number | null; destination: 'app-store' | 'system-trash' }[] } | null> => {
    
    const records = await stack.quarantineStore().byPack(packId);
    return {
      packId,
      records: records
        .sort((a, b) => b.movedAt - a.movedAt)
        .slice(0, 200)
        .map((record) => ({
          id: record.id,
          relPath: record.relPath,
          originPath: record.originPath,
          movedAt: record.movedAt,
          restoredAt: record.restoredAt,
          destination: record.destination ?? 'app-store',
        })),
    };
  });

  register(IPC['miniapps:feedback-list'], async (_event, packId: any): Promise<{ packId: string; rootPath: string; relPath: string; verdict: string; source: string }[]> => {
    
    const rows = await stack.store().feedbackList(packId);
    return rows.map((row) => ({ packId: row.packId, rootPath: row.rootPath, relPath: row.relPath, verdict: row.verdict, source: row.source }));
  });

  register(IPC['miniapps:feedback-clear'], async (_event, packId: any, relPath: any): Promise<number> => {
    
    const path = typeof relPath === 'string' && relPath.length > 0 && relPath.length <= 2048 ? relPath : undefined;
    return stack.store().feedbackClear(packId, path);
  });

  register(IPC['miniapps:quarantine-status'], async (_event, packId: any): Promise<{ total: number; restorable: number; bytes: number }> => {
    const scoped = typeof packId === 'string' && packId.length > 0 && packId.length <= 200 ? packId : undefined;
    const all = scoped ? await stack.quarantineStore().byPack(scoped) : [];
    const active = all.filter((record) => record.restoredAt === null);
    return {
      total: all.length,
      restorable: active.filter((record) => record.destination !== 'system-trash').length,
      bytes: active.reduce((sum, record) => sum + record.size, 0),
    };
  });

  register(IPC['miniapps:empty-quarantine'], async (_event, packId: any): Promise<{ ok: true; removed: number } | { ok: false; error: string }> => {
    
    const removed = await stack.quarantineService.empty(packId);
    return { ok: true, removed };
  });

  register(IPC['miniapps:window-open'], async (_event, packId: any, runId: any): Promise<{ ok: true; opened: boolean } | { ok: false; error: string }> => {
    
    
    return stack.windows.openReportWindow(packId, runId);
  });

  register(IPC['miniapps:host-profile'], async (): Promise<Record<string, unknown>> => {
    const { desktopHostProfileView } = await import('@shared/app-pack/mapping');
    const { desktopT2Isolation } = await import('./isolation');
    return desktopHostProfileView(desktopT2Isolation());
  });

  register(IPC['miniapps:sources-list'], async (): Promise<MiniAppSourcesState> => stack.sources.listState());

  register(IPC['miniapps:source-add'], async (_event, descriptor: any, secretValues: any): Promise<AddSourceResult> => {
    if (typeof descriptor === 'string') {
      if (descriptor.length === 0 || descriptor.length > 8192) {
        return { ok: false, error: 'Invalid source descriptor.' };
      }
      try {
        descriptor = JSON.parse(descriptor);
      } catch {
        return { ok: false, error: 'The source descriptor is not valid JSON.' };
      }
    }
    
    
    const secrets: Record<string, string> = {};
    if (secretValues && typeof secretValues === 'object') {
      for (const [slot, value] of Object.entries(secretValues as Record<string, string>)) {
        
        secrets[slot] = value;
      }
    }
    return stack.sources.addSource(descriptor, Object.keys(secrets).length > 0 ? secrets : undefined);
  });

  register(IPC['miniapps:source-remove'], async (_event, sourceId: any): Promise<{ ok: true } | { ok: false; error: string }> => {
    
    return stack.sources.removeSource(sourceId);
  });

  register(IPC['miniapps:source-sync'], async (_event, sourceId: any): Promise<SourceSyncResult> => {
    
    return stack.sources.syncSource(sourceId);
  });

  register(IPC['miniapps:source-install'], async (event, sourceId: any, extensionId: any, consent: any): Promise<InstallExtensionResult> => {
    if (!isConsentEcho(consent)) {
      return { ok: false, error: 'Consent must echo the displayed digest and capabilities — a renderer-asserted boolean is not consent (D7).' };
    }
    const approved = await confirmNativeConsent(
      event,
      'Install',
      `Install extension "${String(extensionId)}" ${consent.version}?`,
      `Digest: ${consent.digest}\nCapabilities: ${consent.capabilities.join(', ') || 'none'}\nSource: ${String(sourceId)}`
    );
    if (!approved) {
      return { ok: false, error: 'Consent was cancelled.' };
    }
    return stack.sources.installExtension(sourceId, extensionId, consent);
  });

  register(IPC['miniapps:source-apply-update'], async (event, sourceId: any, extensionId: any, consent: any): Promise<ApplyUpdateResult> => {
    if (consent !== null && !isConsentEcho(consent)) {
      return { ok: false, error: 'Consent must be null (the auto-apply window) or echo the displayed digest and capabilities (D7/D22).' };
    }
    if (consent !== null) {
      const approved = await confirmNativeConsent(
        event,
        'Apply update',
        `Update extension "${String(extensionId)}" to ${consent.version}?`,
        `Digest: ${consent.digest}\nCapabilities: ${consent.capabilities.join(', ') || 'none'}\nSource: ${String(sourceId)}`
      );
      if (!approved) {
        return { ok: false, error: 'Consent was cancelled.' };
      }
    }
    return stack.sources.applyUpdate(sourceId, extensionId, consent);
  });

  register(IPC['miniapps:source-restore'], async (_event, extensionId: any): Promise<RestoreExtensionResult> => {
    
    return stack.sources.restoreExtension(extensionId);
  });

  register(IPC['miniapps:command-execute'],
    async (_event, packId: any, commandId: any, argv: any): Promise<{ ok: true; text: string } | { ok: false; error: string }> => {
      
      
      
      return stack.executePackCommand(packId, commandId, Array.isArray(argv) ? (argv as string[]) : []);
    }
  );

  register(IPC['miniapps:rule-impact'],
    async (_event, packId: string, draft: { keep: string[]; review: string[]; junk: string[] }): Promise<MiniAppRuleImpactView | null> => {
      const latest = await runService.recentRuns(packId, 1);
      const run = latest[0];
      if (!run) {
        return null;
      }
      const bindings = registry.bindingsFor(packId);
      const listEntries = (list: 'keep' | 'ask' | 'candidate'): string[] => {
        const binding = bindings.find((entry) => entry.list === list);
        if (!binding) {
          return [];
        }
        const draftKey = list === 'keep' ? 'keep' : list === 'ask' ? 'review' : 'junk';
        return draft[draftKey];
      };
      const items = await runService.itemsOfRun(run.id);
      return replayRuleImpact(run.id, items, {
        keep: listEntries('keep'),
        review: listEntries('ask'),
        junk: listEntries('candidate'),
      });
    }
  );
}

