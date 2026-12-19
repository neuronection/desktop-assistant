import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { LLMProviderType, type LLMProvider } from '@shared/types';
import { mergeWithDefaults, type AppConfig } from '@shared/config/AppConfig';
import { setAuditSink, type AiCallRecord } from '@main/ai/audit';
import { decisionSlot, JEV_MODEL_ID } from '@shared/ai/decisions';
import { validateManifest, type ValidatedPack } from '@shared/app-pack';
import { PackFs, validateRunRoot } from '@main/apps/capabilities/fs';
import { nodePackFsDeps } from '@main/apps/capabilities/node-fs';
import { PackDecideBridge } from '@main/apps/capabilities/decide';
import { PackRunBridge } from '@main/apps/capabilities/run';
import { DecisionLimiter } from '@main/ai/decide/limiter';
import { MiniAppRunService, EventCoalescer, type ServiceRunEvent } from '@main/apps/run/RunService';
import type { MiniAppRunItemRow, MiniAppRunRow, MiniAppRunStore } from '@main/apps/run/store';
import { evaluateCondition, classifyItem, composeVerdict, parseRuleEntry, type SignalContext } from '@main/apps/runner/evaluate';

class MemoryStore implements MiniAppRunStore {
  readonly runs = new Map<string, MiniAppRunRow>();
  readonly items: MiniAppRunItemRow[] = [];
  readonly feedback: { packId: string; rootPath: string; relPath: string; verdict: 'keep' | 'ask' | 'candidate'; source: 'override' | 'exclude' }[] = [];

  async createRun(row: MiniAppRunRow): Promise<void> {
    this.runs.set(row.id, { ...row });
  }
  async updateRun(id: string, patch: Partial<MiniAppRunRow>): Promise<void> {
    const run = this.runs.get(id);
    if (run) {
      Object.assign(run, patch);
    }
  }
  async getRun(id: string): Promise<MiniAppRunRow | null> {
    return this.runs.get(id) ?? null;
  }
  async runsByStatus(status: MiniAppRunRow['status']): Promise<MiniAppRunRow[]> {
    return [...this.runs.values()].filter((run) => run.status === status);
  }
  async recentRuns(packId?: string, limit = 20): Promise<MiniAppRunRow[]> {
    return [...this.runs.values()]
      .filter((run) => packId === undefined || run.packId === packId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit);
  }
  async appendItem(row: MiniAppRunItemRow): Promise<void> {
    const index = this.items.findIndex((item) => item.runId === row.runId && item.fingerprint === row.fingerprint);
    if (index >= 0) {
      this.items[index] = row;
    } else {
      this.items.push(row);
    }
  }
  async updateItemVerdict(runId: string, relPath: string, verdict: MiniAppRunItemRow['verdict'], decidedBy: string): Promise<boolean> {
    const index = this.items.findIndex((item) => item.runId === runId && item.relPath === relPath);
    if (index < 0) {
      return false;
    }
    this.items[index] = { ...this.items[index], verdict, decidedBy, evidence: { userOverride: true } };
    return true;
  }
  async upsertFeedback(row: { packId: string; rootPath: string; relPath: string; verdict: 'keep' | 'ask' | 'candidate'; source: 'override' | 'exclude' }): Promise<void> {
    const index = this.feedback.findIndex(
      (entry) => entry.packId === row.packId && entry.rootPath === row.rootPath && entry.relPath === row.relPath
    );
    if (index >= 0) {
      this.feedback[index] = row;
    } else {
      this.feedback.push(row);
    }
  }
  async feedbackList(packId: string) {
    return this.feedback.filter((entry) => entry.packId === packId).map((entry) => ({ ...entry }));
  }
  async feedbackClear(packId: string, relPath?: string): Promise<number> {
    const before = this.feedback.length;
    this.feedback = this.feedback.filter((entry) => !(entry.packId === packId && (relPath === undefined || entry.relPath === relPath)));
    return before - this.feedback.length;
  }
  async pruneRuns(keepPerPack: number): Promise<number> {
    const sorted = [...this.runs.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    const perPack = new Map<string, number>();
    const doomed: string[] = [];
    for (const run of sorted) {
      if (['paused', 'interrupted', 'running', 'queued'].includes(run.status)) {
        continue;
      }
      const seen = (perPack.get(run.packId) ?? 0) + 1;
      perPack.set(run.packId, seen);
      if (seen > keepPerPack) {
        doomed.push(run.id);
      }
    }
    for (const id of doomed) {
      this.runs.delete(id);
      this.items = this.items.filter((item) => item.runId !== id);
    }
    return doomed.length;
  }
  async feedbackFor(packId: string, rootPath: string): Promise<Map<string, { packId: string; rootPath: string; relPath: string; verdict: 'keep' | 'ask' | 'candidate'; source: 'override' | 'exclude' }>> {
    const map = new Map<string, { packId: string; rootPath: string; relPath: string; verdict: 'keep' | 'ask' | 'candidate'; source: 'override' | 'exclude' }>();
    for (const entry of this.feedback) {
      if (entry.packId === packId && entry.rootPath === rootPath) {
        map.set(entry.relPath, entry);
      }
    }
    return map;
  }
  async itemsOfRun(runId: string): Promise<MiniAppRunItemRow[]> {
    return this.items.filter((item) => item.runId === runId);
  }
  async findCachedVerdict(key: Parameters<MiniAppRunStore['findCachedVerdict']>[0]): Promise<Omit<MiniAppRunItemRow, 'runId'> | null> {
    const matches = this.items.filter(
      (item) =>
        item.packId === key.packId &&
        item.packVersion === key.packVersion &&
        item.configHash === key.configHash &&
        item.engineId === key.engineId &&
        item.fingerprint === key.fingerprint
    );
    if (matches.length === 0) {
      return null;
    }
    const { runId: _runId, ...rest } = matches[matches.length - 1];
    return rest;
  }
}

const audit: AiCallRecord[] = [];

beforeEach(() => {
  audit.length = 0;
  setAuditSink(async (record) => {
    audit.push(record);
  });
});

let root = '';

beforeEach(() => {
  const base = join(process.cwd(), 'node_modules', '.tmp');
  mkdirSync(base, { recursive: true });
  root = mkdtempSync(join(base, 'pack-runner-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function seedTree(): void {
  mkdirSync(join(root, 'node_modules', 'lib'), { recursive: true });
  const past = (days: number) => new Date(Date.now() - days * 86_400_000);
  const { utimesSync } = require('node:fs') as typeof import('node:fs');
  writeFileSync(join(root, 'important.key'), 'secret');
  writeFileSync(join(root, 'fresh-note.txt'), 'recent');
  writeFileSync(join(root, 'weird.bin'), 'x');
  writeFileSync(join(root, 'mystery.dat'), 'unknown');
  utimesSync(join(root, 'weird.bin'), past(400), past(400));
  utimesSync(join(root, 'mystery.dat'), past(400), past(400));
  writeFileSync(join(root, 'node_modules', 'lib', 'index.js'), 'module.exports = 1');
  utimesSync(join(root, 'node_modules', 'lib', 'index.js'), past(300), past(300));
}

function makePack(overrides: Record<string, unknown> = {}): ValidatedPack {
  const manifest = {
    apiVersion: 1,
    id: 'runner-test',
    version: '1.0.0',
    kind: 'assessment',
    capabilities: ['fs-read', 'decision', 'run', 'report'],
    privacy: { sendsContent: false, sensitiveGlobs: [] },
    run: {
      scan: {},
      classify: {
        veto: [{ id: 'exceptions', when: { signal: 'meta.path', op: 'matches-any', valueSignal: 'config.exceptions' } }],
        keep: [{ id: 'fresh', when: { signal: 'meta.ageDays', op: 'lt', valueSignal: 'config.freshDays' } }],
        ask: [{ id: 'weird', when: { signal: 'meta.ext', op: 'eq', value: 'bin' } }],
        candidate: [{ id: 'cache', when: { signal: 'meta.path', op: 'matches', value: 'node_modules/**' } }],
      },
      decide: { questions: [{ id: 'safe', type: 'noul', instructions: 'Safe to delete?' }] },
      compose: { candidateWhen: { all: [{ signal: 'rule.cache', op: 'eq', value: true }, { signal: 'answer.safe.confidence', op: 'gte', value: 0.8 }] } },
    },
    report: { nodes: [{ id: 'items', type: 'table', columns: ['path'] }, { id: 'ev', type: 'evidence' }] },
    configSchema: {
      type: 'object',
      properties: {
        freshDays: { type: 'number', default: 7, minimum: 0, maximum: 3650 },
        exceptions: { type: 'array', items: { type: 'string' }, default: [] },
      },
    },
    i18n: {
      defaultLocale: 'en',
      locales: {
        en: {
          title: 'Runner test',
          'rule.exceptions': 'Exception',
          'rule.fresh': 'Fresh',
          'rule.weird': 'Weird',
          'rule.cache': 'Cache',
          'rule.everything': 'Everything',
          'config.freshDays': 'Fresh days',
          'config.exceptions': 'Exceptions',
          'report.items': 'Items',
          'report.ev': 'Evidence',
        },
      },
    },
    ...overrides,
  };
  const result = validateManifest(manifest);
  if (!result.ok) {
    throw new Error(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; '));
  }
  return result.pack;
}

const provider: LLMProvider = {
  id: 'provider-1',
  name: 'Test',
  type: LLMProviderType.OPENAI,
  apiKey: '',
  apiBase: 'https://api.example.com',
  timeout: 1000,
  temperature: 0.7,
  maxTokens: 1000,
  systemPrompt: '',
  availableModels: [
    { id: 'model-mini', name: 'Mini', caps: [] },
    { id: JEV_MODEL_ID, name: 'Jev (latest)', caps: ['decision'], decisionTransport: 'systemone' },
  ],
  customModels: [],
};

function decisionSlotConfig(): AppConfig {
  return mergeWithDefaults({
    providers: [provider],
    defaultProviderId: provider.id,
    defaultChatModelId: 'model-mini',
    taskAssignments: { [decisionSlot('boolean-gate')]: JEV_MODEL_ID } as never,
  } as Partial<AppConfig>);
}

type StubAsk = (input: string, questions: never) => Promise<Parameters<PackDecideBridge['ask']>[1] extends never ? never : Awaited<ReturnType<PackDecideBridge['ask']>>>;

interface Harness {
  store: MemoryStore;
  service: MiniAppRunService;
  events: ServiceRunEvent[];
  asks: { input: string }[];
}

async function harness(
  pack: ValidatedPack,
  config: Record<string, unknown>,
  ask: StubAsk | null,
  options: { maxModelCalls?: number } = {}
): Promise<Harness> {
  const store = new MemoryStore();
  const events: ServiceRunEvent[] = [];
  const asks: { input: string }[] = [];
  return { store, service: makeService(store, events, asks, pack, config, ask, options), events, asks };
}

function makeService(
  store: MemoryStore,
  events: ServiceRunEvent[],
  asks: { input: string }[],
  pack: ValidatedPack,
  config: Record<string, unknown>,
  ask: StubAsk | null,
  options: {
    maxModelCalls?: number;
    notify?: (title: string, body: string) => void;
    decide?: { ask: PackDecideBridge['ask'] } | null;
    newId?: () => string;
    digest?: (input: { runId: string; packId: string; totals: MiniAppRunTotals; samples: string[] }) => Promise<string | null>;
  }
): MiniAppRunService {
  const runBridge = new PackRunBridge({ newId: () => `run-${Math.random()}`, now: () => Date.now() });
  const decide =
    options.decide !== undefined
      ? options.decide
      : ask
        ? {
            ask: (async (input: string, questions: never) => {
              asks.push({ input });
              return ask(input, questions);
            }) as unknown as { ask: PackDecideBridge['ask'] },
          }
        : null;
  return new MiniAppRunService({
    store,
    runBridge,
    getPack: (packId) => (packId === 'runner-test' ? { pack, config, title: 'Runner test' } : null),
    openFs: async (_candidate, rootPath) => {
      const validated = await validateRunRoot(rootPath, { home: '/home/tester', userData: '/x', platform: 'linux' }, nodePackFsDeps);
      if (!validated.ok) {
        return validated;
      }
      return { ok: true, value: new PackFs(validated.value.root, validated.value.dev, nodePackFsDeps) };
    },
    decideFor: () => decide,
    resolveEngineId: async () => ({ ok: true as const, engineId: 'llm' }),
    broadcast: (event) => events.push(event),
    createConversation: async (title) => ({ id: `conv-${title}` }),
    createRunMessage: async (_conversationId, _content, _metadata) => ({ id: `msg-${Math.random()}` }),
    updateRunMessage: async () => undefined,
    notify: options.notify ?? (() => undefined),
    packTitle: () => 'Runner test',
    now: () => Date.now(),
    newId: options.newId ?? (() => `run-${Math.random().toString(36).slice(2, 8)}`),
    defaultMaxModelCalls: options.maxModelCalls,
    ...(options.digest ? { digest: options.digest } : {}),
  });
}

async function startAndWait(harness_: Harness, maxModelCalls?: number): Promise<MiniAppRunRow> {
  const started = await harness_.service.start('runner-test', root, maxModelCalls !== undefined ? { maxModelCalls } : {});
  expect(started.ok).toBe(true);
  if (!started.ok) {
    throw new Error('start failed');
  }
  for (let spin = 0; spin < 500; spin += 1) {
    const run = await harness_.store.getRun(started.runId);
    if (run && ['done', 'paused', 'failed', 'canceled'].includes(run.status)) {
      return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('run did not settle');
}

function okAsk(confidence: number) {
  return async () => ({
    ok: true as const,
    value: {
      engine: 'stub',
      confidence,
      answers: { safe: { type: 'choice' as const, choice: 'yes', probabilities: { yes: confidence }, confidence } },
    },
  });
}

describe('assessment runner — classify/compose semantics (stub decide)', () => {
  it('rules finalize the majority; the model sees only the residual; evidence lands per verdict', async () => {
    seedTree();
    const pack = makePack();
    const h = await harness(pack, { freshDays: 7, exceptions: ['*.key'] }, okAsk(0.9));
    const run = await startAndWait(h);
    expect(run.status).toBe('done');
    const items = await h.store.itemsOfRun(run.id);
    const byPath = new Map(items.map((item) => [item.relPath, item]));
    expect(byPath.get('important.key')).toMatchObject({ verdict: 'keep', decidedBy: 'rule:host-sensitive' });
    expect(byPath.get('fresh-note.txt')).toMatchObject({ verdict: 'keep', decidedBy: 'rule:fresh' });
    expect(byPath.get('weird.bin')).toMatchObject({ verdict: 'ask', decidedBy: 'rule:weird' });
    expect(byPath.get('node_modules/lib/index.js')).toMatchObject({ verdict: 'candidate', decidedBy: 'engine:stub' });
    expect(byPath.get('node_modules/lib/index.js')?.evidence).toMatchObject({ rule: 'cache', list: 'candidate' });
    expect(byPath.get('mystery.dat')).toMatchObject({ verdict: 'ask', decidedBy: 'engine:stub' });
    expect(h.asks.length).toBe(2);
    expect(run.totals).toMatchObject({ scanned: 5, keep: 2, ask: 2, candidate: 1, ruleDecided: 3, modelDecided: 2 });
  });

  it('compose is fail-closed: low confidence demotes a candidate rule hit to ask', async () => {
    seedTree();
    const pack = makePack();
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.3));
    const run = await startAndWait(h);
    const items = await h.store.itemsOfRun(run.id);
    expect(items.find((item) => item.relPath === 'node_modules/lib/index.js')).toMatchObject({ verdict: 'ask' });
    expect(run.totals).toMatchObject({ candidate: 0 });
  });

  it('readContext sends a capped excerpt and the excerpt rides the fingerprint', async () => {
    seedTree();
    const pack = makePack({
      privacy: { sendsContent: true, sensitiveGlobs: [], contentCapBytes: 16 },
      run: {
        scan: {},
        classify: { candidate: [{ id: 'cache', when: { signal: 'meta.path', op: 'matches', value: 'node_modules/**' } }] },
        decide: { questions: [{ id: 'safe', type: 'noul', instructions: 'Safe?' }], readContext: true },
        compose: {},
      },
    });
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.9));
    await startAndWait(h);
    expect(h.asks.length).toBeGreaterThan(0);
    expect(h.asks[0].input).toContain('content (capped excerpt)');
  });
});

describe('assessment runner — budget, resume and cache proven by audit rows (full stack)', () => {
  function scriptedSystemOneBridge(): PackDecideBridge {
    return new PackDecideBridge({
      config: () => decisionSlotConfig(),
      engineDeps: {
        getApiKey: async () => 'key',
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              model: JEV_MODEL_ID,
              answers: { safe: { type: 'noul', noul: 0.5 } },
              usage: { input_tokens: 5, output_tokens: 1 },
            }),
            { status: 200 }
          )) as unknown as typeof fetch,
      },
    });
  }

  function allResidualPack(): ValidatedPack {
    return makePack({
      run: {
        scan: {},
        classify: { candidate: [{ id: 'everything', when: { signal: 'meta.size', op: 'gte', value: 0 } }] },
        decide: { questions: [{ id: 'safe', type: 'noul', instructions: 'Safe?' }] },
        compose: {},
      },
    });
  }

  it('budget exhaustion pauses resumably; resume decides ONLY the pending items', async () => {
    seedTree();
    const pack = allResidualPack();
    const bridge = scriptedSystemOneBridge();
    const store = new MemoryStore();
    const events: ServiceRunEvent[] = [];
    const service = makeService(store, events, [], pack, { freshDays: 7, exceptions: [] }, null, {
      decide: { ask: (input, questions) => bridge.ask(input, questions) },
    });
    const started = await service.start('runner-test', root, { maxModelCalls: 2 });
    expect(started.ok).toBe(true);
    let run = await settle(store, started.ok ? started.runId : '');
    expect(run.status).toBe('paused');
    expect(run.totals?.pending).toBe(2);
    expect(run.totals).toMatchObject({ keep: 1, ruleDecided: 1 });
    expect(run.estimateCalls).toBe(4);
    expect(audit.length).toBe(2);

    const resumed = await service.resume(run.id);
    expect(resumed.ok).toBe(true);
    run = await settle(store, run.id);
    expect(run.status).toBe('done');
    expect(run.actualCalls).toBe(4);
    expect(run.totals).toMatchObject({ pending: 0, cacheHits: 2, modelDecided: 4 });
    expect(audit.length).toBe(4);
  });

  it('a fresh run over an unchanged tree is fully cache-served (zero new audit rows)', async () => {
    seedTree();
    const pack = allResidualPack();
    const bridge = scriptedSystemOneBridge();
    const store = new MemoryStore();
    const service = makeService(store, [], [], pack, { freshDays: 7, exceptions: [] }, null, {
      decide: { ask: (input, questions) => bridge.ask(input, questions) },
    });
    const first = await service.start('runner-test', root, {});
    expect(first.ok).toBe(true);
    const firstRun = await settle(store, first.ok ? first.runId : '');
    expect(firstRun.status).toBe('done');
    const auditAfterFirst = audit.length;
    expect(auditAfterFirst).toBe(4);

    const second = await service.start('runner-test', root, {});
    expect(second.ok).toBe(true);
    const secondRun = await settle(store, second.ok ? second.runId : '');
    expect(secondRun.status).toBe('done');
    expect(secondRun.totals).toMatchObject({ cacheHits: 4, modelDecided: 0 });
    expect(audit.length).toBe(auditAfterFirst);
  });
});

describe('assessment runner — parallel decision window (plan 28)', () => {
  it('scheduled runs persist disallowArm; manual starts do not (plan 33 D1)', async () => {
    seedTree();
    const pack = makePack();
    const scheduled = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.9));
    const started = await scheduled.service.start('runner-test', root, { disallowArm: true });
    expect(started.ok).toBe(true);
    await settle(scheduled.store, started.ok ? started.runId : '');
    expect((await scheduled.store.getRun(started.ok ? started.runId : ''))?.disallowArm).toBe(true);

    const manual = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.9));
    const manualStarted = await manual.service.start('runner-test', root, {});
    expect(manualStarted.ok).toBe(true);
    await settle(manual.store, manualStarted.ok ? manualStarted.runId : '');
    expect((await manual.store.getRun(manualStarted.ok ? manualStarted.runId : ''))?.disallowArm).toBe(false);
  });

  function seedResidualTree(count: number): void {
    for (let index = 0; index < count; index += 1) {
      writeFileSync(join(root, `residual-${String(index).padStart(2, '0')}.dat`), 'x');
    }
  }

  function allResidual(): ValidatedPack {
    return makePack({
      run: {
        scan: {},
        classify: { candidate: [{ id: 'everything', when: { signal: 'meta.size', op: 'gte', value: 0 } }] },
        decide: { questions: [{ id: 'safe', type: 'noul', instructions: 'Safe?' }] },
        compose: {},
      },
    });
  }

  it('out-of-order ask settlement still persists in scan order with identical counts', async () => {
    seedTree();
    const pack = allResidual();
    const callOrder: string[] = [];
    const settleOrder: string[] = [];
    const store = new MemoryStore();
    const events: ServiceRunEvent[] = [];
    const service = makeService(store, events, [], pack, { freshDays: 7, exceptions: [] }, null, {
      decide: {
        ask: (async (input: string) => {
          callOrder.push(input);
          const position = callOrder.length - 1;
          await new Promise((resolve) => setTimeout(resolve, (4 - position) * 8));
          settleOrder.push(input);
          return {
            ok: true as const,
            value: { engine: 'stub', confidence: 0.9, answers: { safe: { type: 'choice' as const, choice: 'yes', probabilities: { yes: 0.9 }, confidence: 0.9 } } },
          };
        }) as unknown as PackDecideBridge['ask'],
      },
    });
    const started = await service.start('runner-test', root, {});
    expect(started.ok).toBe(true);
    const run = await settle(store, started.ok ? started.runId : '');
    expect(run.status).toBe('done');
    expect(settleOrder[0]).not.toBe(callOrder[0]);

    const rows = store.items.filter((item) => item.runId === run.id);
    expect(rows.map((row) => row.relPath)).toHaveLength(5);
    expect(run.totals).toMatchObject({ modelDecided: 4, ruleDecided: 1, pending: 0 });
    expect(run.actualCalls).toBe(4);

    const other = new MemoryStore();
    const otherService = makeService(other, [], [], pack, { freshDays: 7, exceptions: [] }, null, {
      decide: {
        ask: (async () => ({
          ok: true as const,
          value: { engine: 'stub', confidence: 0.9, answers: { safe: { type: 'choice' as const, choice: 'yes', probabilities: { yes: 0.9 }, confidence: 0.9 } } },
        })) as unknown as PackDecideBridge['ask'],
      },
    });
    const otherStarted = await otherService.start('runner-test', root, {});
    expect(otherStarted.ok).toBe(true);
    const second = await settle(other, otherStarted.ok ? otherStarted.runId : '');
    expect(second.status).toBe('done');
    expect(store.items.filter((item) => item.runId === run.id).map((item) => item.relPath)).toEqual(
      other.items.filter((item) => item.runId === second.id).map((item) => item.relPath)
    );
  });

  it('the window is bounded by 4 and actually overlaps asks', async () => {
    seedResidualTree(12);
    const pack = allResidual();
    const hooks = { started: 0, settled: 0, maxInFlight: 0, inFlight: 0 };
    const store = new MemoryStore();
    const service = makeService(store, [], [], pack, { freshDays: 7, exceptions: [] }, null, {
      decide: {
        ask: (async () => {
          hooks.started += 1;
          hooks.inFlight += 1;
          hooks.maxInFlight = Math.max(hooks.maxInFlight, hooks.inFlight);
          await new Promise((resolve) => setTimeout(resolve, 6));
          hooks.inFlight -= 1;
          hooks.settled += 1;
          return {
            ok: true as const,
            value: { engine: 'stub', confidence: 0.9, answers: { safe: { type: 'choice' as const, choice: 'yes', probabilities: { yes: 0.9 }, confidence: 0.9 } } },
          };
        }) as unknown as PackDecideBridge['ask'],
      },
    });
    const started = await service.start('runner-test', root, {});
    expect(started.ok).toBe(true);
    const run = await settle(store, started.ok ? started.runId : '');
    expect(run.status).toBe('done');
    expect(hooks.maxInFlight).toBeGreaterThan(1);
    expect(hooks.maxInFlight).toBeLessThanOrEqual(4);
    expect(hooks.started).toBe(12);
    expect(store.items.filter((item) => item.runId === run.id)).toHaveLength(12);
  });

  it('cancel mid-window: no new launches, in-flight persists, the rest stays pending', async () => {
    seedResidualTree(12);
    const pack = allResidual();
    const hooks = { started: 0, settled: 0, maxInFlight: 0, inFlight: 0 };
    const pending: Array<() => void> = [];
    const releaseAll = (): void => {
      for (const resolve of pending.splice(0)) {
        resolve();
      }
    };
    const store = new MemoryStore();
    const events: ServiceRunEvent[] = [];
    const service = makeService(store, events, [], pack, { freshDays: 7, exceptions: [] }, null, {
      decide: {
        ask: (async () => {
          hooks.started += 1;
          hooks.inFlight += 1;
          hooks.maxInFlight = Math.max(hooks.maxInFlight, hooks.inFlight);
          await new Promise<void>((resolve) => pending.push(resolve));
          hooks.inFlight -= 1;
          hooks.settled += 1;
          return {
            ok: true as const,
            value: { engine: 'stub', confidence: 0.9, answers: { safe: { type: 'choice' as const, choice: 'yes', probabilities: { yes: 0.9 }, confidence: 0.9 } } },
          };
        }) as unknown as PackDecideBridge['ask'],
      },
    });
    const started = await service.start('runner-test', root, {});
    expect(started.ok).toBe(true);

    await waitFor(() => hooks.started >= 4);
    await service.cancel(started.ok ? started.runId : '');
    releaseAll();
    const run = await settle(store, started.ok ? started.runId : '');

    expect(run.status).toBe('canceled');
    expect(hooks.started).toBe(4);
    expect(store.items.filter((item) => item.runId === run.id)).toHaveLength(4);
    expect(run.totals?.pending).toBe(8);
  });

  function waitFor(predicate: () => boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      let spins = 0;
      const tick = (): void => {
        spins += 1;
        if (predicate()) {
          resolve();
          return;
        }
        if (spins > 2000) {
          reject(new Error('waitFor: condition never held'));
          return;
        }
        setTimeout(tick, 5);
      };
      tick();
    });
  }
});

async function settle(store: MemoryStore, runId: string): Promise<MiniAppRunRow> {
  for (let spin = 0; spin < 500; spin += 1) {
    const run = await store.getRun(runId);
    if (run && ['done', 'paused', 'failed', 'canceled'].includes(run.status)) {
      return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('run did not settle');
}

describe('RunService — lifecycle rules', () => {
  it('user overrides win over rules and the model, persist, and are applied by later runs', async () => {
    seedTree();
    const pack = makePack();
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.9));
    const first = await startAndWait(h);
    expect(first.status).toBe('done');
    expect(h.asks.length).toBe(2);

    await h.store.upsertFeedback({ packId: 'runner-test', rootPath: first.rootPath, relPath: 'mystery.dat', verdict: 'candidate', source: 'override' });
    await h.store.upsertFeedback({ packId: 'runner-test', rootPath: first.rootPath, relPath: 'weird.bin', verdict: 'keep', source: 'exclude' });

    const second = await h.service.start('runner-test', root, {});
    expect(second.ok).toBe(true);
    const secondRun = await settle(h.store, second.ok ? second.runId : '');
    expect(secondRun.status).toBe('done');
    const items = await h.store.itemsOfRun(secondRun.id);
    expect(items.find((item) => item.relPath === 'mystery.dat')).toMatchObject({ verdict: 'candidate', decidedBy: 'override:override' });
    expect(items.find((item) => item.relPath === 'weird.bin')).toMatchObject({ verdict: 'keep', decidedBy: 'override:exclude' });
    expect(secondRun.totals).toMatchObject({ ruleDecided: 4 });
  });

  it('boot reconciliation marks orphaned running rows interrupted', async () => {
    seedTree();
    const pack = makePack();
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, null);
    await h.store.createRun({
      id: 'orphan', packId: 'runner-test', packVersion: pack.manifest.version, rootPath: root,
      configHash: 'x', engineId: 'llm', status: 'running', totals: null, estimateCalls: 0, actualCalls: 1,
      inputTokens: 0, outputTokens: 0, error: null, conversationId: null, startedAt: 1, updatedAt: 1, finishedAt: null,
    });
    const count = await h.service.reconcileBoot();
    expect(count).toBe(1);
    expect((await h.store.getRun('orphan'))?.status).toBe('interrupted');
  });

  it('a completed run survives a restart: a fresh service reads the same store', async () => {
    seedTree();
    const pack = makePack();
    const events: ServiceRunEvent[] = [];
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.9));
    const run = await startAndWait(h);
    expect(run.status).toBe('done');
    const restarted = makeService(h.store, events, [], pack, { freshDays: 7, exceptions: [] }, null, {});
    const rows = await restarted.recentRuns('runner-test', 10);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'done', actualCalls: 2 });
    const items = await restarted.itemsOfRun(run.id);
    expect(items).toHaveLength(5);
  });

  it('refuses a second concurrent run for the same pack and unknown packs', async () => {
    seedTree();
    const pack = makePack();
    const hang = new Promise<never>(() => undefined);
    const ask = async () => hang;
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, ask as unknown as StubAsk);
    const started = await h.service.start('runner-test', root, {});
    expect(started.ok).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const runRow = started.ok ? await h.store.getRun(started.runId) : null;
    expect(runRow?.status).toBe('running');
    const dup = await h.service.start('runner-test', root, {});
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.error.code).toBe('invalid');
    }
    const missing = await h.service.start('ghost', root, {});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error.code).toBe('not-found');
    }
    if (started.ok) {
      await h.service.cancel(started.runId);
    }
  });

  it('cancel settles the run and keeps already-decided items', async () => {
    seedTree();
    const pack = makePack();
    let calls = 0;
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, (async () => {
      calls += 1;
      const run = [...h.store.runs.values()].find((candidate) => candidate.status === 'running');
      if (run && calls >= 1) {
        await h.service.cancel(run.id);
      }
      return okAsk(0.9)();
    }) as unknown as StubAsk);
    const run = await startAndWait(h);
    expect(['canceled', 'done']).toContain(run.status);
    const items = await h.store.itemsOfRun(run.id);
    expect(items.length).toBeGreaterThan(0);
  });
});

describe('evaluate — condition semantics', () => {
  const context = (overrides: Partial<SignalContext> = {}): SignalContext => ({
    meta: { path: 'node_modules/lib/index.js', name: 'index.js', ext: 'js', size: 100, ageDays: 30 },
    config: { exceptions: ['*.key', 'keep/**'], freshDays: 7 },
    matchedRules: new Set(['cache']),
    answers: { safe: { type: 'choice', choice: 'yes', probabilities: { yes: 0.9 }, confidence: 0.9 } },
    ...overrides,
  });

  it('composites, comparisons, membership and globs evaluate', () => {
    expect(evaluateCondition({ all: [{ signal: 'meta.size', op: 'gt', value: 10 }, { signal: 'meta.ext', op: 'eq', value: 'js' }] }, context())).toBe(true);
    expect(evaluateCondition({ any: [{ signal: 'meta.ext', op: 'eq', value: 'png' }, { not: { signal: 'rule.cache', op: 'eq', value: true } }] }, context())).toBe(false);
    expect(evaluateCondition({ signal: 'meta.ageDays', op: 'lt', valueSignal: 'config.freshDays' }, context())).toBe(false);
    expect(evaluateCondition({ signal: 'config.freshDays', op: 'lt', value: 10 }, context())).toBe(true);
    expect(evaluateCondition({ signal: 'meta.path', op: 'matches-any', valueSignal: 'config.exceptions' }, { ...context(), meta: { ...context().meta, path: 'keep/me.txt' } })).toBe(true);
    expect(evaluateCondition({ signal: 'answer.safe.confidence', op: 'gte', value: 0.8 }, context())).toBe(true);
    expect(evaluateCondition({ signal: 'answer.safe.choice', op: 'eq', value: 'yes' }, context())).toBe(true);
  });

  it('unresolved signals fail closed', () => {
    expect(evaluateCondition({ signal: 'answer.ghost.confidence', op: 'gte', value: 0 }, context())).toBe(false);
    expect(evaluateCondition({ signal: 'rule.nope', op: 'eq', value: true }, context())).toBe(false);
  });

  it('classify order is veto → keep → ask → candidate with first-match evidence', () => {
    const step = {
      veto: [{ id: 'v', when: { signal: 'meta.ext', op: 'eq', value: 'js' } }],
      keep: [{ id: 'k1', when: { signal: 'meta.ext', op: 'eq', value: 'js' } }],
      ask: [],
      candidate: [],
    };
    expect(classifyItem(step, context())).toMatchObject({ kind: 'final', verdict: 'keep', rule: 'v', list: 'veto' });
    const residual = classifyItem({ veto: [], keep: [], ask: [], candidate: [{ id: 'c', when: { signal: 'meta.size', op: 'gte', value: 0 } }] }, context());
    expect(residual).toMatchObject({ kind: 'residual', candidateRule: 'c' });
  });

  it('compose defaults to ask', () => {
    expect(composeVerdict({}, context())).toBe('ask');
    expect(composeVerdict({ keepWhen: { signal: 'rule.cache', op: 'eq', value: true } }, context())).toBe('keep');
  });
});

describe('DecisionLimiter — interactive priority', () => {
  it('interactive requests overtake queued background work when a slot frees', async () => {
    const limiter = new DecisionLimiter(1);
    const order: string[] = [];
    const releaseBackground = await limiter.acquire('background');
    const backgroundPromise = (async () => {
      const release = await limiter.acquire('background');
      order.push('background-2');
      release();
    })();
    const interactivePromise = (async () => {
      const release = await limiter.acquire('interactive');
      order.push('interactive');
      release();
    })();
    await new Promise((resolve) => setTimeout(resolve, 5));
    releaseBackground();
    await Promise.all([backgroundPromise, interactivePromise]);
    expect(order).toEqual(['interactive', 'background-2']);
  });
});

describe('audit round 1 — host baseline, truncation, prune, coalescer', () => {
  it('host-sensitive files finalize as keep regardless of pack rules and never reach the model', async () => {
    seedTree();
    const pack = makePack();
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.9));
    const run = await startAndWait(h);
    const items = await h.store.itemsOfRun(run.id);
    const sensitive = items.find((item) => item.relPath === 'important.key');
    expect(sensitive).toMatchObject({ verdict: 'keep', decidedBy: 'rule:host-sensitive' });
    expect(h.asks.length).toBe(2);
  });

  it('pack-declared sensitiveGlobs are excluded before a content excerpt reaches the decision model', async () => {
    seedTree();
    writeFileSync(join(root, 'private.pii'), 'secret customer details');
    const pack = makePack({
      privacy: { sendsContent: true, sensitiveGlobs: ['*.pii'], contentCapBytes: 64 },
      run: {
        scan: {},
        classify: { candidate: [{ id: 'everything', when: { signal: 'meta.size', op: 'gte', value: 0 } }] },
        decide: { questions: [{ id: 'safe', type: 'noul', instructions: 'Safe?' }], readContext: true },
        compose: {},
      },
      configSchema: {
        type: 'object',
        properties: { freshDays: { type: 'number', default: 7, minimum: 0, maximum: 3650 }, exceptions: { type: 'array', items: { type: 'string' }, default: [] } },
      },
    });
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.9));
    const run = await startAndWait(h);
    const items = await h.store.itemsOfRun(run.id);
    expect(items.find((item) => item.relPath === 'private.pii')).toMatchObject({
      verdict: 'keep',
      decidedBy: 'rule:host-sensitive',
    });
    expect(h.asks.some((ask) => ask.input.includes('private.pii'))).toBe(false);
    expect(h.asks.some((ask) => ask.input.includes('secret customer details'))).toBe(false);
  });

  it('a truncated scan is surfaced honestly in totals', async () => {
    seedTree();
    const pack = makePack({
      capabilities: ['fs-read', 'run'],
      run: { scan: { fileCap: 2 }, classify: { keep: [{ id: 'everything', when: { signal: 'meta.size', op: 'gte', value: 0 } }] }, compose: {} },
      report: undefined,
    });
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, null);
    const run = await startAndWait(h);
    expect(run.totals?.scanTruncated).toBe(true);
    expect(run.status).toBe('done');
  });

  it('run retention prunes finished runs past the cap, keeping paused ones', async () => {
    seedTree();
    const pack = makePack();
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, null);
    for (let index = 0; index < 3; index += 1) {
      await h.store.createRun({
        id: `old-${index}`, packId: 'runner-test', packVersion: pack.manifest.version, rootPath: root,
        configHash: 'x', engineId: 'none', status: 'done', totals: null, estimateCalls: 0, actualCalls: 0,
        inputTokens: 0, outputTokens: 0, error: null, conversationId: null,
        startedAt: index, updatedAt: index, finishedAt: index,
      });
    }
    await h.store.createRun({
      id: 'paused-keep', packId: 'runner-test', packVersion: pack.manifest.version, rootPath: root,
      configHash: 'x', engineId: 'none', status: 'paused', totals: null, estimateCalls: 0, actualCalls: 0,
      inputTokens: 0, outputTokens: 0, error: null, conversationId: null,
      startedAt: 1, updatedAt: 1, finishedAt: null,
    });
    const pruned = await h.store.pruneRuns(2);
    expect(pruned).toBe(1);
    expect(await h.store.getRun('old-0')).toBeNull();
    expect(await h.store.getRun('paused-keep')).not.toBeNull();
  });
});

describe('EventCoalescer — run:item broadcast storms are batched', () => {
  it('buffers item events into batched run:items counts and flushes on interval or demand', () => {
    let clock = 1_000;
    const emitted: Record<string, unknown>[] = [];
    const coalescer = new EventCoalescer(() => clock, 250);
    for (let index = 0; index < 500; index += 1) {
      coalescer.push({ type: 'item', relPath: `f${index}`, verdict: 'candidate', decidedBy: 'engine:stub' }, (payload) => emitted.push(payload));
      clock += 1;
    }
    coalescer.push({ type: 'progress', phase: 'decide', done: 500, total: 500 }, (payload) => emitted.push(payload));
    const forwarded = emitted.filter((event) => event.type === 'run:items');
    expect(forwarded.length).toBeLessThan(10);
    expect(forwarded.reduce((sum, event) => sum + Number(event.count), 0)).toBe(500);
    coalescer.flush((payload) => emitted.push(payload));
    const total = emitted.reduce((sum, event) => (event.type === 'run:items' ? sum + Number(event.count) : sum), 0);
    expect(total).toBe(500);
    expect(emitted.filter((event) => event.type === 'run:progress').length).toBeLessThanOrEqual(3);
  });
});

describe('plan 51 S1 — user rule sets', () => {
  function userRulesPack(): ValidatedPack {
    return makePack({
      run: {
        scan: {},
        classify: {
          veto: [{ id: 'exceptions', when: { signal: 'meta.path', op: 'matches-any', valueSignal: 'config.exceptions' } }],
          keep: [
            { id: 'user-keep', when: { signal: 'meta.path', op: 'matches-any', valueSignal: 'config.keepRules' } },
            { id: 'fresh', when: { signal: 'meta.ageDays', op: 'lt', valueSignal: 'config.freshDays' } },
          ],
          ask: [
            { id: 'user-review', when: { signal: 'meta.path', op: 'matches-any', valueSignal: 'config.reviewRules' } },
            { id: 'weird', when: { signal: 'meta.ext', op: 'eq', value: 'bin' } },
          ],
          candidate: [
            { id: 'cache', when: { signal: 'meta.path', op: 'matches', value: 'node_modules/**' } },
            { id: 'user-junk', when: { signal: 'meta.path', op: 'matches-any', valueSignal: 'config.junkRules' } },
          ],
        },
        decide: { questions: [{ id: 'safe', type: 'noul', instructions: 'Safe to delete?' }] },
        compose: { candidateWhen: { all: [{ signal: 'rule.cache', op: 'eq', value: true }, { signal: 'answer.safe.confidence', op: 'gte', value: 0.8 }] } },
      },
      configSchema: {
        type: 'object',
        properties: {
          freshDays: { type: 'number', default: 7, minimum: 0, maximum: 3650 },
          exceptions: { type: 'array', items: { type: 'string' }, default: [] },
          keepRules: { type: 'array', items: { type: 'string' }, default: [], maxItems: 64 },
          reviewRules: { type: 'array', items: { type: 'string' }, default: [], maxItems: 64 },
          junkRules: { type: 'array', items: { type: 'string' }, default: [], maxItems: 64 },
        },
      },
      i18n: {
        defaultLocale: 'en',
        locales: {
          en: {
            title: 'Runner test',
            'rule.exceptions': 'Exception',
            'rule.fresh': 'Fresh',
            'rule.weird': 'Weird',
            'rule.cache': 'Cache',
            'rule.everything': 'Everything',
            'rule.user-keep': 'On your keep list',
            'rule.user-review': 'On your review list',
            'rule.user-junk': 'On your junk list',
            'config.freshDays': 'Fresh days',
            'config.exceptions': 'Exceptions',
            'config.keepRules': 'Keep rules',
            'config.reviewRules': 'Review rules',
            'config.junkRules': 'Junk rules',
            'report.items': 'Items',
            'report.ev': 'Evidence',
          },
        },
      },
    });
  }

  function userRulesConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { freshDays: 7, exceptions: [], keepRules: [], reviewRules: [], junkRules: [], ...overrides };
  }

  it('empty rule lists match nothing', async () => {
    seedTree();
    const pack = userRulesPack();
    const h = await harness(pack, userRulesConfig(), okAsk(0.9));
    const run = await startAndWait(h);
    const items = await h.store.itemsOfRun(run.id);
    expect(items.some((item) => item.decidedBy.startsWith('rule:user-'))).toBe(false);
  });

  it('user-keep wins evidence in the keep list', async () => {
    seedTree();
    const pack = userRulesPack();
    const h = await harness(pack, userRulesConfig({ keepRules: ['mystery.dat'] }), okAsk(0.9));
    const run = await startAndWait(h);
    const items = await h.store.itemsOfRun(run.id);
    expect(items.find((item) => item.relPath === 'mystery.dat')).toMatchObject({
      verdict: 'keep',
      decidedBy: 'rule:user-keep',
    });
    expect(items.find((item) => item.relPath === 'mystery.dat')?.evidence).toMatchObject({ rule: 'user-keep', list: 'keep' });
  });

  it('veto still outranks user-keep', async () => {
    seedTree();
    const pack = userRulesPack();
    const h = await harness(pack, userRulesConfig({ keepRules: ['mystery.dat'], exceptions: ['mystery.dat'] }), okAsk(0.9));
    const run = await startAndWait(h);
    const items = await h.store.itemsOfRun(run.id);
    expect(items.find((item) => item.relPath === 'mystery.dat')).toMatchObject({
      verdict: 'keep',
      decidedBy: 'rule:exceptions',
    });
    expect(items.find((item) => item.relPath === 'mystery.dat')?.evidence).toMatchObject({ list: 'veto' });
  });

  it('user-review and user-junk route to their lists', async () => {
    seedTree();
    const pack = userRulesPack();
    const h = await harness(pack, userRulesConfig({ reviewRules: ['mystery.dat'], junkRules: ['mystery.dat'] }), okAsk(0.9));
    const run = await startAndWait(h);
    const items = await h.store.itemsOfRun(run.id);
    expect(items.find((item) => item.relPath === 'mystery.dat')).toMatchObject({ verdict: 'ask', decidedBy: 'rule:user-review' });

    const junked = await harness(pack, userRulesConfig({ junkRules: ['mystery.dat'] }), okAsk(0.9));
    const junkedRun = await startAndWait(junked);
    const junkedItems = await junked.store.itemsOfRun(junkedRun.id);
    expect(junkedItems.find((item) => item.relPath === 'mystery.dat')?.evidence).toMatchObject({ rule: 'user-junk', list: 'candidate' });
    expect(junked.asks.some((ask) => ask.input.includes('mystery.dat'))).toBe(true);
  });

  it(':days suffix gates on age; plain globs are untouched', async () => {
    seedTree();
    const pack = userRulesPack();
    const gated = await harness(pack, userRulesConfig({ junkRules: ['mystery.dat:401'] }), okAsk(0.9));
    const gatedRun = await startAndWait(gated);
    const gatedItems = await gated.store.itemsOfRun(gatedRun.id);
    expect(gatedItems.find((item) => item.relPath === 'mystery.dat')?.evidence?.rule).toBeUndefined();

    const fired = await harness(pack, userRulesConfig({ junkRules: ['mystery.dat:399'] }), okAsk(0.9));
    const firedRun = await startAndWait(fired);
    const firedItems = await fired.store.itemsOfRun(firedRun.id);
    expect(firedItems.find((item) => item.relPath === 'mystery.dat')?.evidence).toMatchObject({ rule: 'user-junk', list: 'candidate' });

    const plain = await harness(pack, userRulesConfig({ junkRules: ['mystery.dat'] }), okAsk(0.9));
    const plainRun = await startAndWait(plain);
    const plainItems = await plain.store.itemsOfRun(plainRun.id);
    expect(plainItems.find((item) => item.relPath === 'mystery.dat')?.evidence).toMatchObject({ rule: 'user-junk' });

    const keepGated = await harness(pack, userRulesConfig({ keepRules: ['fresh-note.txt:30'] }), okAsk(0.9));
    const keepGatedRun = await startAndWait(keepGated);
    const keepGatedItems = await keepGated.store.itemsOfRun(keepGatedRun.id);
    expect(keepGatedItems.find((item) => item.relPath === 'fresh-note.txt')?.decidedBy).toBe('rule:fresh');
  });

  it('parseRuleEntry splits the :days suffix; plain globs parse unchanged', () => {
    expect(parseRuleEntry('*.log:30')).toEqual({ glob: '*.log', minAgeDays: 30 });
    expect(parseRuleEntry('drafts/**:90')).toEqual({ glob: 'drafts/**', minAgeDays: 90 });
    expect(parseRuleEntry('*.log')).toEqual({ glob: '*.log', minAgeDays: null });
    expect(parseRuleEntry('**/build:7/output.bin')).toEqual({ glob: '**/build:7/output.bin', minAgeDays: null });
  });

  it('matches-any honors the :days minimum age per entry', () => {
    const condition = { signal: 'meta.path', op: 'matches-any' as const, valueSignal: 'config.junkRules' };
    const context = (ageDays: number): SignalContext => ({
      meta: { path: 'x/app.log', name: 'app.log', ext: 'log', size: 1, ageDays },
      config: { junkRules: ['*.log:30', 'other.txt'] },
      matchedRules: new Set<string>(),
      answers: {},
    });
    expect(evaluateCondition(condition, context(31))).toBe(true);
    expect(evaluateCondition(condition, context(29))).toBe(false);
  });

  it('evidence.meta rides rule- and model-decided items', async () => {
    seedTree();
    const pack = userRulesPack();
    const h = await harness(pack, userRulesConfig(), okAsk(0.9));
    const run = await startAndWait(h);
    const items = await h.store.itemsOfRun(run.id);
    const byPath = new Map(items.map((item) => [item.relPath, item]));
    expect(byPath.get('fresh-note.txt')?.evidence?.meta).toMatchObject({ ext: 'txt' });
    expect(typeof byPath.get('fresh-note.txt')?.evidence?.meta?.size).toBe('number');
    expect(typeof byPath.get('mystery.dat')?.evidence?.meta?.ageDays).toBe('number');
  });

  it('the policy section appears in the ask input, caps per list, skips over-length globs, and disappears when empty', async () => {
    seedTree();
    const pack = userRulesPack();
    const long = `${'a'.repeat(201)}*.log`;
    const many = Array.from({ length: 45 }, (_, index) => `dir-${String(index).padStart(2, '0')}/**`);
    const withRules = await harness(pack, userRulesConfig({ keepRules: many, junkRules: ['*.junk', long] }), okAsk(0.9));
    await startAndWait(withRules);
    const input = withRules.asks[0]?.input ?? '';
    expect(input).toContain('user keep policy');
    expect(input).toContain('always kept:');
    expect(input).toContain('considered junk:');
    expect(input).toContain('- dir-00/**');
    expect(input).toContain('- dir-39/**');
    expect(input).not.toContain('dir-40/**');
    expect(input).not.toContain(long);
    expect(input.length).toBeLessThan(4000);

    const withoutRules = await harness(pack, userRulesConfig(), okAsk(0.9));
    await startAndWait(withoutRules);
    expect(withoutRules.asks[0]?.input).not.toContain('user keep policy');
  });

  it('changing a rule list invalidates the verdict cache', async () => {    seedTree();
    const pack = userRulesPack();
    const scripted = (): PackDecideBridge =>
      new PackDecideBridge({
        config: () => decisionSlotConfig(),
        engineDeps: {
          getApiKey: async () => 'key',
          fetchImpl: (async () =>
            new Response(
              JSON.stringify({
                model: JEV_MODEL_ID,
                answers: { safe: { type: 'noul', noul: 0.5 } },
                usage: { input_tokens: 5, output_tokens: 1 },
              }),
              { status: 200 }
            )) as unknown as typeof fetch,
        },
      });
    const store = new MemoryStore();
    const first = makeService(store, [], [], pack, userRulesConfig({ keepRules: ['nothing-at-all'] }), null, {
      decide: { ask: (input, questions) => scripted().ask(input, questions) },
    });
    const firstStarted = await first.start('runner-test', root, {});
    expect(firstStarted.ok).toBe(true);
    const firstRun = await settle(store, firstStarted.ok ? firstStarted.runId : '');
    expect(firstRun.status).toBe('done');
    const auditAfterFirst = audit.length;
    expect(auditAfterFirst).toBeGreaterThan(0);

    const second = makeService(store, [], [], pack, userRulesConfig({ keepRules: ['mystery.dat'] }), null, {
      decide: { ask: (input, questions) => scripted().ask(input, questions) },
    });
    const secondStarted = await second.start('runner-test', root, {});
    expect(secondStarted.ok).toBe(true);
    const secondRun = await settle(store, secondStarted.ok ? secondStarted.runId : '');
    expect(secondRun.status).toBe('done');
    expect(secondRun.totals).toMatchObject({ cacheHits: 0 });
    expect(audit.length).toBeGreaterThan(auditAfterFirst);
  });
});

describe('plan 51 S4 — setup upgrades (runner semantics)', () => {
  function knobPack(): ValidatedPack {
    return makePack({
      run: {
        scan: {},
        classify: { candidate: [{ id: 'cache', when: { signal: 'meta.path', op: 'matches', value: 'node_modules/**' } }] },
        decide: { questions: [{ id: 'safe', type: 'noul', instructions: 'Safe?' }] },
        compose: { candidateWhen: { all: [{ signal: 'answer.safe.confidence', op: 'gte', valueSignal: 'config.candidateConfidence' }] } },
      },
      configSchema: {
        type: 'object',
        properties: {
          candidateConfidence: { type: 'number', default: 0.8, minimum: 0.5, maximum: 0.99 },
        },
      },
      i18n: {
        defaultLocale: 'en',
        locales: {
          en: {
            title: 'Knob test',
            'rule.cache': 'Cache',
            'config.candidateConfidence': 'Model confidence required to propose quarantine',
            'report.items': 'Items',
            'report.ev': 'Evidence',
          },
        },
      },
    });
  }

  it('candidateConfidence rides compose as a valueSignal: raising the knob demotes candidates to ask', async () => {
    seedTree();
    const pack = knobPack();
    const lenient = await harness(pack, { candidateConfidence: 0.8 }, okAsk(0.85));
    const lenientRun = await startAndWait(lenient);
    const lenientItems = await lenient.store.itemsOfRun(lenientRun.id);
    expect(lenientItems.find((item) => item.relPath === 'node_modules/lib/index.js')?.verdict).toBe('candidate');

    const strict = await harness(pack, { candidateConfidence: 0.9 }, okAsk(0.85));
    const strictRun = await startAndWait(strict);
    const strictItems = await strict.store.itemsOfRun(strictRun.id);
    expect(strictItems.find((item) => item.relPath === 'node_modules/lib/index.js')?.verdict).toBe('ask');
  });

  it('a rules-only start (maxModelCalls 0) lands paused with the residual pending', async () => {
    seedTree();
    const pack = makePack();
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.9));
    const started = await h.service.start('runner-test', root, { maxModelCalls: 0 });
    expect(started.ok).toBe(true);
    const run = await settle(h.store, started.ok ? started.runId : '');
    expect(run.status).toBe('paused');
    expect(run.totals?.pending).toBe(2);
    expect(h.asks).toHaveLength(0);

    const resumed = await h.service.resume(run.id);
    expect(resumed.ok).toBe(true);
    const done = await settle(h.store, run.id);
    expect(done.status).toBe('done');
    expect(done.totals?.pending).toBe(0);
    expect(h.asks.length).toBe(2);
  });
});

describe('plan 51 S5 — decision-input robustness', () => {
  function feedbackPack(compose: Record<string, unknown> = {}): ValidatedPack {
    return makePack({
      run: {
        scan: {},
        classify: { candidate: [{ id: 'cache', when: { signal: 'meta.path', op: 'matches', value: 'node_modules/**' } }] },
        decide: {
          questions: [
            { id: 'safe', type: 'noul', instructions: 'Safe?' },
            { id: 'recoverability', type: 'score', instructions: 'Recoverable?', levels: ['irreplaceable', 'hard', 'regenerable', 'trivial'] },
          ],
        },
        compose,
      },
      configSchema: {
        type: 'object',
        properties: {
          freshDays: { type: 'number', default: 7, minimum: 0, maximum: 3650 },
          exceptions: { type: 'array', items: { type: 'string' }, default: [] },
          keepConfidence: { type: 'number', default: 0.9, minimum: 0.5, maximum: 0.99 },
          learnFromFeedback: { type: 'boolean', default: true },
          feedbackExamples: { type: 'number', default: 20, minimum: 0, maximum: 20 },
        },
      },
      i18n: {
        defaultLocale: 'en',
        locales: {
          en: {
            title: 'Feedback test',
            'rule.cache': 'Cache',
            'config.freshDays': 'Fresh days',
            'config.exceptions': 'Exceptions',
            'config.keepConfidence': 'Keep confidence',
            'config.learnFromFeedback': 'Learn from feedback',
            'config.feedbackExamples': 'Feedback examples',
            'report.items': 'Items',
            'report.ev': 'Evidence',
          },
        },
      },
    });
  }

  function scoreAsk(confidence: number) {
    return async () => ({
      ok: true as const,
      value: {
        engine: 'stub',
        confidence,
        answers: {
          safe: { type: 'choice' as const, choice: 'yes', probabilities: { yes: confidence }, confidence },
          recoverability: { type: 'score' as const, score: 3, probabilities: {}, confidence },
        },
      },
    });
  }

  it('keepWhen rides config.keepConfidence as a valueSignal', async () => {
    seedTree();
    const pack = feedbackPack({ keepWhen: { all: [{ signal: 'answer.recoverability.confidence', op: 'gte', valueSignal: 'config.keepConfidence' }] } });
    const lenient = await harness(pack, { freshDays: 7, exceptions: [], keepConfidence: 0.9 }, scoreAsk(0.92));
    const lenientRun = await startAndWait(lenient);
    const lenientItems = await lenient.store.itemsOfRun(lenientRun.id);
    expect(lenientItems.find((item) => item.relPath === 'mystery.dat')?.verdict).toBe('keep');

    const strict = await harness(pack, { freshDays: 7, exceptions: [], keepConfidence: 0.95 }, scoreAsk(0.92));
    const strictRun = await startAndWait(strict);
    const strictItems = await strict.store.itemsOfRun(strictRun.id);
    expect(strictItems.find((item) => item.relPath === 'mystery.dat')?.verdict).toBe('ask');
  });

  it('few-shot feedback: injects recent same-root overrides, excludes host-sensitive paths, honors the cap and toggle, marks evidence', async () => {
    seedTree();
    for (let index = 0; index < 25; index += 1) {
      writeFileSync(join(root, `prev-${String(index).padStart(2, '0')}.dat`), 'x');
    }
    const pack = feedbackPack();
    const h = await harness(pack, { freshDays: 7, exceptions: [] }, okAsk(0.9));
    await h.store.upsertFeedback({ packId: 'runner-test', rootPath: h.store.runs.size > 0 ? root : root, relPath: 'mystery.dat', verdict: 'candidate', source: 'override' });
    await h.store.upsertFeedback({ packId: 'runner-test', rootPath: root, relPath: 'important.key', verdict: 'keep', source: 'override' });
    for (let index = 0; index < 25; index += 1) {
      await h.store.upsertFeedback({ packId: 'runner-test', rootPath: root, relPath: `prev-${String(index).padStart(2, '0')}.dat`, verdict: 'candidate', source: 'override' });
    }
    const run = await startAndWait(h);
    const input = h.asks[0]?.input ?? '';
    expect(input).toContain('the user previously decided');
    expect(input).toContain('- candidate: prev-24.dat');
    expect(input).not.toContain('important.key');
    expect(input).not.toContain('- candidate: prev-00.dat');
    const items = await h.store.itemsOfRun(run.id);
    expect(items.find((item) => item.relPath === 'node_modules/lib/index.js')?.evidence?.feedbackExamples).toBe(20);

    const capped = await harness(pack, { freshDays: 7, exceptions: [], feedbackExamples: 2 }, okAsk(0.9));
    for (let index = 0; index < 25; index += 1) {
      await capped.store.upsertFeedback({ packId: 'runner-test', rootPath: root, relPath: `prev-${String(index).padStart(2, '0')}.dat`, verdict: 'candidate', source: 'override' });
    }
    await startAndWait(capped);
    const cappedInput = capped.asks[0]?.input ?? '';
    expect(cappedInput).toContain('- candidate: prev-24.dat');
    expect(cappedInput).not.toContain('prev-21.dat');

    const off = await harness(pack, { freshDays: 7, exceptions: [], learnFromFeedback: false }, okAsk(0.9));
    await off.store.upsertFeedback({ packId: 'runner-test', rootPath: root, relPath: 'mystery.dat', verdict: 'candidate', source: 'override' });
    const offRun = await startAndWait(off);
    const offInput = off.asks.find((ask) => ask.input.includes('mystery.dat'))?.input ?? '';
    expect(offInput).not.toContain('the user previously decided');
    const offItems = await off.store.itemsOfRun(offRun.id);
    expect(offItems.find((item) => item.relPath === 'mystery.dat')?.evidence?.feedbackExamples).toBeUndefined();
  });

  it('guidelines ride the ask input capped at 2000 chars, structured format included', async () => {
    seedTree();
    const pack = feedbackPack();
    const structured = ['ALWAYS KEEP:', '- contracts/**', 'SCORING HINTS — safe: generated files are safe'].join('\n');
    const h = await harness(pack, { freshDays: 7, exceptions: [], guidelines: structured }, okAsk(0.9));
    await startAndWait(h);
    const input = h.asks[0]?.input ?? '';
    expect(input).toContain('user guidelines:');
    expect(input).toContain('ALWAYS KEEP:');
    expect(input).toContain('SCORING HINTS — safe: generated files are safe');

    const long = await harness(feedbackPack(), { freshDays: 7, exceptions: [], guidelines: 'x'.repeat(2400) }, okAsk(0.9));
    await startAndWait(long);
    const longInput = long.asks[0]?.input ?? '';
    const guidelinesPart = longInput.split('user guidelines:\n')[1]?.split('\n')[0] ?? '';
    expect(guidelinesPart.length).toBe(2000);
  });

  it('binary excerpts are sniffed and skipped honestly; text excerpts still ride', async () => {
    seedTree();
    writeFileSync(join(root, 'blob.bin'), Buffer.from([0x00, 0x01, 0x02, 0x00, 0xff, 0x00, 0x7f, 0x01, 0x02, 0x03, 0x00, 0x01, 0xff, 0xfe, 0x00, 0x02]));
    writeFileSync(join(root, 'text.txt'), 'plain readable text');
    const pack = makePack({
      privacy: { sendsContent: true, sensitiveGlobs: [], contentCapBytes: 64 },
      run: {
        scan: {},
        classify: { candidate: [{ id: 'everything', when: { signal: 'meta.size', op: 'gte', value: 0 } }] },
        decide: { questions: [{ id: 'safe', type: 'noul', instructions: 'Safe?' }], readContext: true },
        compose: {},
      },
      configSchema: {
        type: 'object',
        properties: { freshDays: { type: 'number', default: 7, minimum: 0, maximum: 3650 }, exceptions: { type: 'array', items: { type: 'string' }, default: [] } },
      },
    });
    const h = await harness(pack, { freshDays: 400, exceptions: [] }, okAsk(0.9));
    const run = await startAndWait(h);
    const items = await h.store.itemsOfRun(run.id);
    const blob = items.find((item) => item.relPath === 'blob.bin');
    expect(blob?.evidence?.excerptSkipped).toBe('binary');
    const blobAsk = h.asks.find((ask) => ask.input.includes('path: blob.bin'));
    expect(blobAsk?.input).not.toContain('content (capped excerpt)');
    const textAsk = h.asks.find((ask) => ask.input.includes('path: text.txt'));
    expect(textAsk?.input).toContain('content (capped excerpt)');
    expect(textAsk?.input).toContain('plain readable text');
  });
});

describe('plan 51 S6 — run digest integration (one call per done run)', () => {
  function residualPack(): ValidatedPack {
    return makePack({
      run: {
        scan: {},
        classify: { candidate: [{ id: 'everything', when: { signal: 'meta.size', op: 'gte', value: 0 } }] },
        decide: { questions: [{ id: 'safe', type: 'noul', instructions: 'Safe?' }] },
        compose: {},
      },
    });
  }

  it('a done run triggers exactly one digest with totals and bounded samples; paused runs trigger none', async () => {
    seedTree();
    const pack = residualPack();
    const digestCalls: { totals: MiniAppRunTotals; samples: string[] }[] = [];
    const store = new MemoryStore();
    const service = makeService(store, [], [], pack, { freshDays: 7, exceptions: [] }, okAsk(0.9), {
      digest: async (input) => {
        digestCalls.push({ totals: input.totals, samples: input.samples });
        return 'Candidates cluster in the residual files.';
      },
    });
    const started = await service.start('runner-test', root, {});
    expect(started.ok).toBe(true);
    const run = await settle(store, started.ok ? started.runId : '');
    expect(run.status).toBe('done');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(digestCalls).toHaveLength(1);
    expect(digestCalls[0].totals.scanned).toBeGreaterThan(0);
    expect(digestCalls[0].samples.length).toBeLessThanOrEqual(50);
    expect(service.digestFor(run.id)).toBe('Candidates cluster in the residual files.');

    const pausedCalls: { totals: MiniAppRunTotals; samples: string[] }[] = [];
    const pausedStore = new MemoryStore();
    const pausedService = makeService(pausedStore, [], [], pack, { freshDays: 7, exceptions: [] }, okAsk(0.9), {
      maxModelCalls: 0,
      digest: async (input) => {
        pausedCalls.push(input);
        return null;
      },
    });
    const paused = await pausedService.start('runner-test', root, { maxModelCalls: 0 });
    expect(paused.ok).toBe(true);
    const pausedRun = await settle(pausedStore, paused.ok ? paused.runId : '');
    expect(pausedRun.status).toBe('paused');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(pausedCalls).toHaveLength(0);
  });
});

describe('run card metadata passes the real turn-metadata envelope (regression)', () => {
  it('the actual start and finish card metadata validate through validateTurnMetadata', async () => {
    const { validateTurnMetadata } = await import('@shared/schema/turnMetadata');
    seedTree();
    const pack = makePack();
    const created: Record<string, unknown>[] = [];
    const updated: Record<string, unknown>[] = [];
    const store = new MemoryStore();
    const service = makeService(store, [], [], pack, { freshDays: 7, exceptions: [] }, okAsk(0.9), {});
    const deps = service['deps'] as typeof service extends { deps: infer D } ? D : never;
    let cardId = 0;
    deps.createRunMessage = async (_conversationId, _content, metadata) => {
      created.push(metadata);
      cardId += 1;
      return { id: `card-${cardId}` };
    };
    deps.updateRunMessage = async (_messageId, _content, metadata) => {
      updated.push(metadata);
    };
    const started = await service.start('runner-test', root, {});
    expect(started.ok).toBe(true);
    expect(created).toHaveLength(1);
    expect(() => validateTurnMetadata(created[0])).not.toThrow();
    const run = await settle(store, started.ok ? started.runId : '');
    expect(run.status).toBe('done');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(updated.length).toBeGreaterThanOrEqual(1);
    for (const metadata of [...created, ...updated]) {
      expect(() => validateTurnMetadata(metadata)).not.toThrow();
    }
    expect((created[0].miniAppRun as { status: string }).status).toBe('running');
    expect((updated[0].miniAppRun as { status: string }).status).toBe('done');
  });
});
