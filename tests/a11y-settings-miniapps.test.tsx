// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import axe from 'axe-core';
import { AppsTab } from '@renderer/settings-react/tabs/AppsTab';
import { MiniAppsSection } from '@renderer/settings-react/apps/MiniAppsSection';
import { TEXT } from '@shared/constants/text';
import type { MiniAppView, MiniAppsState } from '@shared/app-pack';

afterEach(cleanup);

const pack: MiniAppView = {
  id: 'sample-review',
  version: '0.1.0',
  kind: 'assessment',
  title: 'Sample review',
  description: 'Fixture pack for the scan',
  capabilities: ['fs-read', 'decision', 'run', 'report'],
  enabled: true,
  originKind: 'imported',
  importedAt: 1_700_000_000_000,
  configFields: [
    { name: 'freshDays', label: 'Keep files modified within (days)', type: 'number', default: 7, minimum: 0, maximum: 365 },
    { name: 'mode', type: 'string', enum: ['conservative', 'balanced'], default: 'conservative' },
    { name: 'dryRun', type: 'boolean', default: true },
    { name: 'exceptions', type: 'array', default: [] },
  ],
  configValues: { freshDays: 14 },
};

const brokenPack: MiniAppView = {
  ...pack,
  id: 'broken-pack',
  title: 'Broken pack',
  enabled: false,
  error: '$.apiVersion: requires host apiVersion >= 3',
  configFields: [],
  configValues: {},
};

const rulesPack: MiniAppView = {
  ...pack,
  id: 'rules-pack',
  title: 'Rules pack',
  configFields: [
    { name: 'freshDays', label: 'Keep files modified within (days)', type: 'number', default: 7, minimum: 0, maximum: 365 },
    { name: 'keepRules', label: 'Keep rules', type: 'array', default: [] },
    { name: 'junkRules', label: 'Junk rules', type: 'array', default: [] },
  ],
  configValues: {},
  ruleBindings: [
    { ruleId: 'user-keep', list: 'keep', configKey: 'keepRules', label: 'Keep rules' },
    { ruleId: 'user-junk', list: 'candidate', configKey: 'junkRules', label: 'Junk rules' },
  ],
  classifyRules: {
    veto: [{ id: 'exceptions', when: { signal: 'meta.path', op: 'matches-any', valueSignal: 'config.exceptions' } }],
    keep: [{ id: 'user-keep', when: { signal: 'meta.path', op: 'matches-any', valueSignal: 'config.keepRules' } }],
    candidate: [{ id: 'user-junk', when: { signal: 'meta.path', op: 'matches-any', valueSignal: 'config.junkRules' } }],
  },
};

function mockApi(state: MiniAppsState): void {
  window.electronAPI = {
    loadConfig: vi.fn(async () => ({ toolApps: { masterEnabled: true, apps: [], toolBudget: 25 } })),
    getToolApps: vi.fn(async () => ({ apps: [], deferredSupported: false, nativeToolCount: 0 })),
    getToolAppDigestStats: vi.fn(async () => ({})),
    getAppUsageStats: vi.fn(async () => ({ windowDays: 30, total: 0, rows: [] })),
    listToolAppPresets: vi.fn(async () => []),
    getMiniApps: vi.fn(async () => state),
    getMiniAppHostProfile: vi.fn(async () => ({ t2Isolation: 'none' })),
    getMiniAppSources: async () => ({ sources: [], installs: [] }),
    importMiniApp: vi.fn(async () => ({ ok: true, view: pack })),
    removeMiniApp: vi.fn(async () => true),
    setMiniAppEnabled: vi.fn(async () => ({ ok: true })),
    saveMiniAppConfig: vi.fn(async () => ({ ok: true, values: {} })),
    ruleImpactPreview: vi.fn(async () => null),
    openFile: vi.fn(async () => null),
    listMiniAppRuns: vi.fn(async () => [
      {
        id: 'run-1',
        packId: 'sample-review',
        packVersion: '0.1.0',
        rootPath: '/home/tester/projects/demo',
        status: 'done',
        totals: { scanned: 10, keep: 4, ask: 3, candidate: 3, ruleDecided: 6, modelDecided: 4, cacheHits: 0, pending: 0 },
        estimateCalls: 4,
        actualCalls: 4,
        inputTokens: 200,
        outputTokens: 90,
        error: null,
        conversationId: 'conv-1',
        startedAt: 1,
        updatedAt: 2,
        finishedAt: 3,
      },
      {
        id: 'run-2',
        packId: 'sample-review',
        packVersion: '0.1.0',
        rootPath: '/home/tester/projects/demo',
        status: 'paused',
        totals: { scanned: 10, keep: 0, ask: 4, candidate: 0, ruleDecided: 0, modelDecided: 1, cacheHits: 0, pending: 3 },
        estimateCalls: 4,
        actualCalls: 1,
        inputTokens: 50,
        outputTokens: 10,
        error: null,
        conversationId: 'conv-2',
        startedAt: 1,
        updatedAt: 2,
        finishedAt: null,
      },
    ]),
    pickMiniAppRoot: vi.fn(async () => ({ ok: false, error: 'cancelled' })),
    startMiniAppRun: vi.fn(async () => ({ ok: true, runId: 'run-3' })),
    cancelMiniAppRun: vi.fn(async () => ({ ok: true })),
    resumeMiniAppRun: vi.fn(async () => ({ ok: true })),
    miniAppRunReport: vi.fn(async () => null),
    exportMiniAppRun: vi.fn(async () => ({ ok: true, text: 'x', fileName: 'x.md' })),
    diffMiniAppRun: vi.fn(async () => ({ runId: 'run-1', baselineRunId: null, entries: [] })),
    saveFile: vi.fn(async () => null),
    listMiniAppQuarantine: vi.fn(async () => ({ packId: 'sample-review', records: [] })),
    listMiniAppFeedback: vi.fn(async () => []),
    clearMiniAppFeedback: vi.fn(async () => 0),
    restoreMiniAppQuarantineRecord: vi.fn(async () => ({ ok: true, restoredPath: '/x' })),
    emptyMiniAppQuarantine: vi.fn(async () => ({ ok: true, removed: 0 })),
    onMiniAppRunEvent: vi.fn(() => () => undefined),
    restoreBundledMiniApps: vi.fn(async () => ({ ok: true, installed: [] })),
  } as unknown as typeof window.electronAPI;
}

async function scanNoViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container);
  const summary = results.violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
    .join('\n');
  expect(summary).toBe('');
}

const appsTabProps = {
  config: { toolApps: { masterEnabled: true, apps: [], toolBudget: 25 } } as never,
  updateConfig: vi.fn(),
};

async function openPackAction(title: string, action: string): Promise<void> {
  const trigger = await screen.findByRole('button', { name: `Actions for ${title}` });
  fireEvent.pointerDown(trigger, { button: 0 });
  fireEvent.click(await screen.findByRole('menuitem', { name: action }));
}

async function openMiniAppsView() {
  const { container } = render(<AppsTab {...appsTabProps} />);
  const tabs = await screen.findByRole('tablist', { name: /^Integrations$/ });
  fireEvent.click(within(tabs).getByRole('tab', { name: 'Packs' }));
  await screen.findByRole('tabpanel', { name: 'Mini-apps' });
  return container;
}


describe('AppsTab extension-sources view axe scans (plan 32 Phase 8)', () => {
  const consentPayload = {
    extensionId: 'cv-gallery',
    version: '1.1.0',
    subpath: 'cv-gallery',
    digest: 'a'.repeat(64),
    tier: 'T0' as const,
    importClass: 'imported' as const,
    originClass: 'imported' as const,
    capabilities: ['fs-read', 'run', 'report'],
    provenance: { author: 'Ada Author', license: 'MIT', repository: 'https://git.example.com/ada/cv-gallery' },
    disclosure: 'This extension is declarative data only.',
  };
  const sourceState = {
    sources: [
      {
        id: 'src-1',
        kind: 'git',
        origin: 'https://git.example.com/ada/extensions',
        status: 'ok',
        consecutiveFailures: 0,
        candidates: [
          { extensionId: 'cv-gallery', subpath: 'cv-gallery', digest: 'a'.repeat(64), ref: 'v1.1.0', compatible: true, consent: consentPayload },
        ],
        ref: { strategy: 'release-tag' },
        subpath: '',
        installs: [],
      },
    ],
    installs: [
      {
        extensionId: 'installed-pack',
        sourceId: 'src-1',
        version: '1.0.0',
        digest: 'c'.repeat(64),
        pinRef: 'v1.0.0',
        parked: false,
        originClass: 'imported' as const,
        provenance: {},
        consentedAt: 1_700_000_000_000,
        update: {
          state: 'available' as const,
          ref: 'v1.1.0',
          digest: 'a'.repeat(64),
          manifestDiff: { byteIdentical: true, changed: [], versionFrom: '1.0.0', versionTo: '1.0.0', capabilitiesAdded: [], configSchemaChanged: false },
          requiresReconsent: false,
        },
        enabled: false,
      },
    ],
  };

  it('renders the sources block (sources, listed candidates, pinned installs) with no violations', async () => {
    mockApi({ masterEnabled: true, packs: [] });
    window.electronAPI.getMiniAppSources = vi.fn(async () => sourceState);
    const container = await openMiniAppsView();
    fireEvent.click(await screen.findByRole('button', { name: TEXT.MINIAPPS_SOURCES }));
    await screen.findByRole('region', { name: 'Pack sources' });
    expect(await screen.findByText('https://git.example.com/ada/extensions')).toBeTruthy();
    await scanNoViolations(container);
  });

  it('renders the consent dialog with no violations', async () => {
    mockApi({ masterEnabled: true, packs: [] });
    window.electronAPI.getMiniAppSources = vi.fn(async () => sourceState);
    const { container } = render(<MiniAppsSection />);
    fireEvent.click(await screen.findByRole('button', { name: TEXT.MINIAPPS_SOURCES }));
    fireEvent.click(await screen.findByRole('button', { name: 'Install…' }));
    await screen.findByRole('dialog');
    await scanNoViolations(container);
  });

  it('renders the add-source form with no violations', async () => {
    mockApi({ masterEnabled: true, packs: [] });
    window.electronAPI.getMiniAppSources = vi.fn(async () => ({ sources: [], installs: [] }));
    const { container } = render(<MiniAppsSection />);
    fireEvent.click(await screen.findByRole('button', { name: TEXT.MINIAPPS_SOURCES }));
    fireEvent.click(await screen.findByRole('button', { name: TEXT.EXT_SOURCES_ADD }));
    await screen.findByRole('dialog');
    await scanNoViolations(container);
  });
});

describe('AppsTab mini-apps view axe scans (plan 26 S1)', () => {
  it('renders the empty state with no violations', async () => {
    mockApi({ masterEnabled: true, packs: [] });
    const container = await openMiniAppsView();
    expect(screen.getByText('No mini-app packs installed')).toBeTruthy();
    await scanNoViolations(container);
  });

  it('renders installed packs as summary cards (badges, self-disable reason, actions) with no violations', async () => {
    mockApi({ masterEnabled: true, packs: [pack, brokenPack] });
    const container = await openMiniAppsView();
    expect(screen.getByText('Sample review')).toBeTruthy();
    expect(screen.getByText(/Disabled — /)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Actions for Sample review' })).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Actions for Sample review' }), { button: 0 });
    expect(await screen.findByRole('menuitem', { name: TEXT.MINIAPPS_CONFIGURE })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.MINIAPPS_RUNS_TITLE })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.MINIAPPS_REMOVE })).toBeTruthy();
    await scanNoViolations(await screen.findByRole('menu'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByLabelText('Keep files modified within (days)')).toBeNull();
    await scanNoViolations(container);
  });

  it('renders the pack configuration page with no violations', async () => {
    mockApi({ masterEnabled: true, packs: [pack, brokenPack] });
    const container = await openMiniAppsView();
    await openPackAction('Sample review', TEXT.MINIAPPS_CONFIGURE);
    expect(await screen.findByRole('region', { name: 'Pack settings — Sample review' })).toBeTruthy();
    expect(screen.getByLabelText('Keep files modified within (days)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    await scanNoViolations(container);
  });

  it('renders the pack configuration page with the rules editor mounted, with no violations (plan 51 S2.4)', async () => {
    mockApi({ masterEnabled: true, packs: [rulesPack] });
    const container = await openMiniAppsView();
    await openPackAction('Rules pack', TEXT.MINIAPPS_CONFIGURE);
    expect(await screen.findByTestId('rules-editor-rules-pack')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Add a pattern to Keep rules' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Path' })).toBeTruthy();
    await scanNoViolations(container);
  });

  it('renders the runs page (history rows, cost, pending, actions) with no violations', async () => {
    mockApi({ masterEnabled: true, packs: [pack] });
    const container = await openMiniAppsView();
    await openPackAction('Sample review', TEXT.MINIAPPS_RUNS_TITLE);
    expect(await screen.findByRole('region', { name: 'Runs — Sample review' })).toBeTruthy();
    expect(await screen.findByText('Done')).toBeTruthy();
    expect(screen.getByText(/Paused/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Resume run/ })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Export Markdown/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: TEXT.MINIAPPS_RUN_START_RULES_ONLY })).toBeTruthy();
    expect(screen.getByText(/Resuming runs the decision model on the 3 files/)).toBeTruthy();
    await scanNoViolations(container);
  });

  it('renders pre-installed surface packs as cards with their settings one page deep', async () => {
    const surfacePack: MiniAppView = {
      id: 'mini-translate',
      version: '1.1.0',
      kind: 'surface',
      title: 'Translate pad',
      description: 'Live translation pad (palette: /tr).',
      capabilities: ['ui', 'llm'],
      enabled: true,
      originKind: 'bundled',
      configFields: [
        { name: 'padDebounceMs', label: 'Auto-translate delay (ms)', type: 'number', default: 1500, minimum: 0, maximum: 5000 },
      ],
      configValues: { padDebounceMs: 1500 },
    };
    mockApi({ masterEnabled: true, packs: [pack, surfacePack] });
    const container = await openMiniAppsView();
    expect(await screen.findByText('Translate pad')).toBeTruthy();
    expect(screen.getByText(/Pre-installed surfaces/)).toBeTruthy();
    expect(screen.queryByLabelText('Auto-translate delay (ms)')).toBeNull();
    await openPackAction('Translate pad', TEXT.MINIAPPS_CONFIGURE);
    expect(await screen.findByLabelText('Auto-translate delay (ms)')).toBeTruthy();
    await scanNoViolations(container);
  });

  it('tags the bundled deletion review as beta on its card and settings page', async () => {
    const deletionReview: MiniAppView = {
      ...pack,
      id: 'file-deletion-review',
      title: 'Deletion review',
      originKind: 'bundled',
      description: 'Review a folder and quarantine what you do not need.',
    };
    mockApi({ masterEnabled: true, packs: [deletionReview] });
    const container = await openMiniAppsView();
    expect(await screen.findByText('Deletion review')).toBeTruthy();
    expect(screen.getAllByTestId('beta-tag').length).toBeGreaterThan(0);
    await openPackAction('Deletion review', TEXT.MINIAPPS_CONFIGURE);
    expect(await screen.findByRole('region', { name: /Deletion review/ })).toBeTruthy();
    expect(screen.getAllByTestId('beta-tag').length).toBeGreaterThan(0);
    await scanNoViolations(container);
  });

  it('renders the remove confirmation modal with no violations', async () => {
    mockApi({ masterEnabled: true, packs: [pack] });
    const container = await openMiniAppsView();
    await openPackAction('Sample review', TEXT.MINIAPPS_REMOVE);
    await screen.findByText('Remove mini-app pack');
    await scanNoViolations(container);
  });
});
