import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import type { ChatResult } from '@langchain/core/outputs';
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import { createAssistantRunner } from '@main/ai/graphs/assistant';
import { resolvePersonaTools } from '@main/ai/personas/policy';
import type { PersonaToolCandidate } from '@main/ai/personas/types';
import { ToolRegistry } from '@main/ai/tools/registry';
import { ToolPolicyEngine, destructiveLocked, isPersonaEntitled, isPersonaGranted } from '@main/ai/tools/policy';
import type { NativeToolDefinition } from '@main/ai/tools/types';
import { resolveToolMetadata } from '@main/ai/tools/types';
import { buildDefaultToolRegistry } from '@main/ai/tools/native';
import { setAuditSink } from '@main/ai/audit';
import type { LLMProvider } from '@shared/types';
import type { ToolRiskClass } from '@shared/turns';

const provider = { id: 'p1', systemPrompt: '' } as unknown as LLMProvider;

const candidate = (overrides: Partial<PersonaToolCandidate> = {}): PersonaToolCandidate => ({
  key: 'echo',
  category: 'system',
  risk: 'read-only',
  internal: false,
  personaSelectable: true,
  alwaysOn: false,
  defaultEnabled: true,
  ...overrides,
});

const def = (
  name: string,
  overrides: Partial<NativeToolDefinition> = {}
): NativeToolDefinition<{ text: string }> => ({
  name,
  description: `${name} tool.`,
  schema: z.object({ text: z.string() }),
  risk: 'read-only',
  category: 'system',
  summarize: () => name,
  exec: async () => name,
  ...overrides,
});

class ToolCapturingModel extends BaseChatModel {
  lc_serializable = false;
  boundNames: string[] = [];

  _modelType(): string {
    return 'tool_capturing_model';
  }

  _llmType(): string {
    return 'tool_capturing_model';
  }

  _identifyingParams(): Record<string, unknown> {
    return {};
  }

  bindTools(tools: { name: string }[]): this {
    this.boundNames = tools.map((tool) => tool.name);
    return this;
  }

  async _generate(
    _messages: BaseMessage[],
    _options: unknown,
    runManager?: CallbackManagerForLLMRun
  ): Promise<ChatResult> {
    const message = new AIMessage({ content: 'ok' });
    await runManager?.handleLLMNewToken('ok');
    return { generations: [{ text: 'ok', message }] };
  }
}

describe('plan 87d persona tool metadata', () => {
  it('backfills every existing native tool as selectable and on by default', () => {
    const registry = new ToolRegistry();
    registry.register(def('echo'));
    const stored = registry.definition('echo');
    expect(stored).toMatchObject({
      category: 'system',
      internal: false,
      personaSelectable: true,
      alwaysOn: false,
      defaultEnabled: true,
    });
  });

  it('honors explicit overrides (internal, non-selectable, default-disabled, always-on)', () => {
    const registry = new ToolRegistry();
    registry.register(
      def('infra', { internal: true, personaSelectable: false, alwaysOn: true, defaultEnabled: false })
    );
    expect(registry.definition('infra')).toMatchObject({
      internal: true,
      personaSelectable: false,
      alwaysOn: true,
      defaultEnabled: false,
    });
  });

  it('a persona with no rules binds the entire current native chat set', () => {
    const registry = buildDefaultToolRegistry();
    const candidates = registry.list().map((definition) => {
      const metadata = resolveToolMetadata(definition);
      return {
        key: definition.name,
        category: metadata.category,
        risk: definition.risk,
        internal: metadata.internal,
        personaSelectable: metadata.personaSelectable,
        alwaysOn: metadata.alwaysOn,
        defaultEnabled: metadata.defaultEnabled,
      };
    });
    const expected = registry
      .list()
      .filter((definition) => {
        const metadata = resolveToolMetadata(definition);
        return metadata.personaSelectable && !metadata.internal;
      })
      .map((definition) => definition.name)
      .sort();
    const result = resolvePersonaTools({ candidates, rules: [] });
    expect(result.bound).toEqual(expected);
  });

  it('delegates entitlement to the kill switch and grants to the policy decision', () => {
    const reader = () => ({
      toolGrants: {},
      disabledTools: ['echo'],
      grantedRoots: [],
      toolSettings: {},
      classDefaults: {},
    });
    const policy = new ToolPolicyEngine(reader);
    expect(isPersonaEntitled(policy, 'echo')).toBe(false);
    expect(isPersonaEntitled(policy, 'web_fetch')).toBe(true);
    expect(isPersonaEntitled(undefined, 'echo')).toBe(true);
    expect(isPersonaGranted(policy, 'update_file', 'state-changing')).toBe(false);
    expect(isPersonaGranted(policy, 'web_fetch', 'read-only')).toBe(true);
    expect(isPersonaGranted(policy, 'delete_file', 'destructive')).toBe(true);

    const granted = new ToolPolicyEngine(() => ({
      toolGrants: { update_file: 'always' },
      disabledTools: [],
      grantedRoots: [],
      toolSettings: {},
      classDefaults: {},
    }));
    expect(isPersonaGranted(granted, 'update_file', 'state-changing')).toBe(true);
    expect(destructiveLocked('destructive')).toBe(true);
  });
});

describe('plan 87d persona tool resolver (desktop truth table)', () => {
  const base = [
    candidate({ key: 'echo' }),
    candidate({ key: 'web_fetch', category: 'network' }),
    candidate({ key: 'memory_save', defaultEnabled: false }),
    candidate({ key: 'plan', defaultEnabled: false }),
    candidate({ key: 'delete_file', risk: 'destructive' }),
    candidate({ key: 'hidden', personaSelectable: false }),
    candidate({ key: 'ask_user', internal: true, personaSelectable: false, alwaysOn: true }),
  ];

  it('inherits the default enabled native set with no rules', () => {
    const result = resolvePersonaTools({ candidates: base, rules: [] });
    expect(result.bound).toEqual(['ask_user', 'delete_file', 'echo', 'web_fetch']);
    expect(result.dropped).toEqual(
      expect.arrayContaining([
        { toolKey: 'hidden', reason: 'not_persona_selectable' },
        { toolKey: 'memory_save', reason: 'default_disabled' },
      ])
    );
  });

  it('one allow closes the set and can re-enable a default-disabled tool', () => {
    const web = resolvePersonaTools({
      candidates: base,
      rules: [{ toolKey: 'web_fetch', mode: 'allow' }],
    });
    expect(web.bound).toEqual(['ask_user', 'web_fetch']);
    expect(web.dropped).toEqual(
      expect.arrayContaining([
        { toolKey: 'echo', reason: 'persona_allowlist_closed' },
        { toolKey: 'memory_save', reason: 'persona_allowlist_closed' },
      ])
    );

    const memory = resolvePersonaTools({
      candidates: base,
      rules: [{ toolKey: 'memory_save', mode: 'allow' }],
    });
    expect(memory.bound).toEqual(['ask_user', 'memory_save']);
  });

  it('deny only narrows, including a destructive tool (HITL still applies)', () => {
    const result = resolvePersonaTools({
      candidates: base,
      rules: [
        { toolKey: 'echo', mode: 'deny' },
        { toolKey: 'delete_file', mode: 'deny' },
      ],
    });
    expect(result.bound).toEqual(['ask_user', 'web_fetch']);
    expect(result.dropped).toEqual(
      expect.arrayContaining([
        { toolKey: 'echo', reason: 'persona_deny' },
        { toolKey: 'delete_file', reason: 'persona_deny' },
      ])
    );
  });

  it('a stale allow for an unavailable tool never closes the set', () => {
    const result = resolvePersonaTools({
      candidates: base,
      rules: [{ toolKey: 'ghost', mode: 'allow' }],
    });
    expect(result.bound).toEqual(['ask_user', 'delete_file', 'echo', 'web_fetch']);
    expect(result.warnings).toEqual(["persona rule references unknown tool 'ghost'"]);
  });

  it('always-on infrastructure cannot be hidden; entitlement still wins', () => {
    const hidden = resolvePersonaTools({
      candidates: base,
      rules: [{ toolKey: 'ask_user', mode: 'deny' }],
    });
    expect(hidden.bound).toContain('ask_user');
    expect(hidden.warnings).toContain("persona rule for always-on tool 'ask_user' ignored");

    const disabled = resolvePersonaTools({
      candidates: base,
      rules: [],
      isEntitled: (key) => key !== 'echo',
    });
    expect(disabled.bound).not.toContain('echo');
    expect(disabled.dropped).toContainEqual({ toolKey: 'echo', reason: 'not_entitled' });
  });

  it('passes the applicable vendored policy-corpus cases and documents the desktop cuts', () => {
    interface CorpusEntry {
      tool_key: string;
      category: string;
      risk_class: string;
      internal: boolean;
      persona_selectable: boolean;
      always_on: boolean;
      requires_deferred: boolean;
      default_enabled: boolean;
      available: boolean;
    }
    interface CorpusCase {
      name: string;
      overrides: {
        registry_append?: CorpusEntry[];
        entitlement?: { granted: string[] };
        persona?: { tool_rules: Array<{ tool_key: string; mode: string }> };
        scope_policies?: unknown[];
        disabled_infrastructure?: string[];
        deferred_tools?: boolean;
      };
      expect: {
        bound: string[];
        dropped: Record<string, string>;
        warnings: string[];
      };
    }
    const corpus = JSON.parse(
      readFileSync(path.resolve(__dirname, '../contracts/personas/policy-corpus.json'), 'utf8')
    ) as { base: { registry: CorpusEntry[]; entitlement: { granted: string[] } }; cases: CorpusCase[] };

    const toCandidate = (entry: CorpusEntry): PersonaToolCandidate => ({
      key: entry.tool_key,
      category: entry.category,
      risk: entry.risk_class,
      internal: entry.internal,
      personaSelectable: entry.persona_selectable,
      alwaysOn: entry.always_on,
      defaultEnabled: entry.default_enabled,
      available: entry.available,
    });

    // Desktop v1 has no tenant/system scope policies, no admin infrastructure
    // disable list and no deferred-tool surface (`tool_search`). Those corpus
    // cases are web-product policy dimensions documented as n/a here; the
    // remaining resolver rows execute verbatim.
    const supported = corpus.cases.filter(
      (entry) =>
        !entry.overrides.scope_policies?.length &&
        !entry.overrides.disabled_infrastructure?.length &&
        !entry.overrides.deferred_tools
    );
    const skipped = corpus.cases.filter((entry) => !supported.includes(entry));
    expect(supported.map((entry) => entry.name)).toEqual([
      'defaults-inherited',
      'persona-one-allow-closes-set',
      'persona-allow-default-disabled',
      'persona-deny-only-narrows',
      'state-changing-without-grant-stays-inert',
      'destructive-candidate-without-grant',
      'persona-allow-unavailable-never-binds',
      'stale-persona-rule-does-not-close-set',
      'persona-cannot-hide-always-on-infrastructure',
      'destructive-can-be-hidden-by-persona',
      'not-entitled-read-only',
      'not-persona-selectable',
    ]);
    expect(skipped.map((entry) => entry.name)).toEqual(
      expect.arrayContaining([
        'locked-deny-absolute',
        'allowlist-closed-filters-defaults',
        'admin-disables-non-safety-infrastructure',
        'deferred-tools-activate-tool-search',
      ])
    );

    for (const entry of supported) {
      const entries = [
        ...corpus.base.registry,
        ...(entry.overrides.registry_append ?? []),
      ].filter((row) => !row.requires_deferred);
      const candidates = entries.map(toCandidate);
      const byKey = new Map(candidates.map((candidate) => [candidate.key, candidate]));
      const granted = entry.overrides.entitlement?.granted ?? corpus.base.entitlement.granted;
      const rules = (entry.overrides.persona?.tool_rules ?? []).map((rule) => ({
        toolKey: rule.tool_key,
        mode: rule.mode === 'deny' ? ('deny' as const) : ('allow' as const),
      }));
      const result = resolvePersonaTools({
        candidates,
        rules,
        isEntitled: (key) => {
          const candidate = byKey.get(key);
          if (!candidate) return false;
          if (candidate.alwaysOn) return true;
          // Contract policy: read-only tools need a grant; state-changing tools
          // fall through to the grant check below; destructive tools are always
          // candidates (HITL still confirms every call).
          if (candidate.risk === 'read-only') return granted.includes(key);
          return true;
        },
        isGranted: (_key, candidate) =>
          candidate.risk === 'state-changing' ? granted.includes(candidate.key) : true,
      });
      expect(result.bound, entry.name).toEqual(entry.expect.bound);
      expect(
        Object.fromEntries(result.dropped.map((drop) => [drop.toolKey, drop.reason])),
        entry.name
      ).toEqual(entry.expect.dropped);
      expect(result.warnings, entry.name).toEqual(entry.expect.warnings);
    }
  });

  it('produces a stable policy hash from the frozen rules and bound set', () => {
    const first = resolvePersonaTools({
      candidates: base,
      rules: [{ toolKey: 'web_fetch', mode: 'allow' }],
    });
    const second = resolvePersonaTools({
      candidates: base,
      rules: [{ toolKey: 'web_fetch', mode: 'allow' }],
    });
    const other = resolvePersonaTools({
      candidates: base,
      rules: [{ toolKey: 'echo', mode: 'allow' }],
    });
    expect(first.policyHash).toMatch(/^[a-f0-9]{64}$/);
    expect(second.policyHash).toBe(first.policyHash);
    expect(other.policyHash).not.toBe(first.policyHash);
  });
});

describe('plan 87d persona re-checks at every execution site', () => {
  it('buildTools binds only the persona set after the kill switch', () => {
    const registry = new ToolRegistry();
    registry.register(def('echo'));
    registry.register(def('web_fetch'));
    expect(registry.buildTools(undefined, undefined, new Set(['echo'])).map((tool) => tool.name)).toEqual([
      'echo',
    ]);
  });

  it('executeDirect denies a hidden tool before schema parsing or execution', async () => {
    const exec = vi.fn(async () => 'ran');
    const registry = new ToolRegistry();
    registry.register(def('echo', { exec }));
    registry.register(def('web_fetch'));

    const denied = await registry.executeDirect(
      'web_fetch',
      {},
      {},
      new Set(['echo'])
    );
    expect(denied.ok).toBe(false);
    expect(denied.text).toBe('Tool is not available in this persona.');
    expect(denied.durationMs).toBe(0);

    const allowed = await registry.executeDirect('echo', { text: 'x' }, {}, new Set(['echo']));
    expect(allowed.ok).toBe(true);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it('the runner toolFilter cannot widen the bound set but leaves MCP/command tools alone', async () => {
    setAuditSink(async () => undefined);
    const registry = new ToolRegistry();
    registry.register(def('echo'));
    registry.register(def('web_fetch'));
    const model = new ToolCapturingModel({});
    const runner = createAssistantRunner({
      registry,
      createModel: () => model,
      // A permissive dep filter must not defeat the per-run persona bound.
      toolFilter: () => true,
    });
    for await (const _event of runner.run({
      provider,
      modelId: 'test-model',
      apiKey: 'sk-test',
      history: [{ role: 'user', content: 'hi' }],
      threadId: 'conv:turn',
      boundToolKeys: ['echo'],
    })) {
      // drain
    }
    expect(model.boundNames).toContain('echo');
    expect(model.boundNames).not.toContain('web_fetch');
  });

  it('drops an ungranted state-changing tool instead of merely approval-gating it', () => {
    const reader = () => ({
      toolGrants: {},
      disabledTools: [],
      grantedRoots: [],
      toolSettings: {},
      classDefaults: {},
    });
    const policy = new ToolPolicyEngine(reader);
    const resolution = resolvePersonaTools({
      candidates: [candidate({ key: 'update_file', risk: 'state-changing' })],
      rules: [{ toolKey: 'update_file', mode: 'allow' }],
      isEntitled: (key) => isPersonaEntitled(policy, key),
      isGranted: (_key, entry) => isPersonaGranted(policy, entry.key, entry.risk as ToolRiskClass),
    });
    // The persona cannot advertise/bind a state-changing tool the user has not
    // granted; the policy still owns the approval decision when it is granted.
    expect(resolution.bound).toEqual([]);
    expect(resolution.dropped).toContainEqual({ toolKey: 'update_file', reason: 'grant_missing' });
    expect(policy.decision('update_file', 'state-changing')).toBe('approve');
    expect(policy.snapshot().toolGrants).toEqual({});
  });

  it('records persona/version/prompt/tool-policy attribution on the AiCall ledger', async () => {
    const records: import('@main/ai/audit').AiCallRecord[] = [];
    setAuditSink(async (record) => {
      records.push(record);
    });
    const registry = new ToolRegistry();
    registry.register(def('echo'));
    const model = new ToolCapturingModel({});
    const runner = createAssistantRunner({ registry, createModel: () => model });
    for await (const _event of runner.run({
      provider,
      modelId: 'test-model',
      apiKey: 'sk-test',
      history: [{ role: 'user', content: 'hi' }],
      threadId: 'conv:turn',
      boundToolKeys: ['echo'],
      personaAttribution: {
        personaId: 'persona-1',
        personaVersionId: 'version-1',
        personaLocale: 'en',
        personaName: 'General assistant',
        promptHash: 'a'.repeat(64),
        boundToolKeys: ['echo'],
        toolPolicyHash: 'b'.repeat(64),
        fallbackFrom: 'version-0',
        fallbackTo: 'version-1',
      },
    })) {
      // drain
    }
    await vi.waitFor(() => {
      expect(records).toHaveLength(1);
    });
    expect(records[0]).toMatchObject({
      task: 'chat.agent',
      model: 'test-model',
      personaId: 'persona-1',
      personaVersionId: 'version-1',
      personaLocale: 'en',
      promptHash: 'a'.repeat(64),
      boundToolKeys: ['echo'],
      toolPolicyHash: 'b'.repeat(64),
      fallbackFrom: 'version-0',
      fallbackTo: 'version-1',
    });
  });
});
