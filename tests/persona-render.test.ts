import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  MAX_RENDERED_BYTES,
  renderPersona,
  renderPersonaSafe,
  renderPersonaWithFallback,
  runCorpus,
  TemplateError,
  type PersonaVersion,
} from '@main/ai/personas/render';
import { renderPersonaVersionSafe } from '@main/ai/personas/service';
import { buildPersonaVariables } from '@main/ai/personas/resolve';
import { DESKTOP_PERSONA_VARIABLES } from '@main/ai/personas/types';

interface CorpusCase {
  name: string;
  kind: string;
  template?: string;
  template_repeat?: { text: string; times: number };
  context?: string;
  context_repeat?: { path: string; text: string; times: number };
  context_number?: { path: string; literal: string };
  allowed?: string[] | string;
  required?: string[];
  expect: {
    output?: string;
    output_bytes?: number;
    error?: string;
    token?: string;
  };
}

const corpus = JSON.parse(
  readFileSync(path.resolve(__dirname, '../contracts/personas/corpus.json'), 'utf8')
) as {
  cases: CorpusCase[];
  contexts: Record<string, Record<string, unknown>>;
  allowed_variables: string[];
  health_allowed_variables: string[];
};

function expand(testCase: CorpusCase): string {
  if (typeof testCase.template === 'string') {
    return testCase.template;
  }
  if (testCase.template_repeat) {
    return testCase.template_repeat.text.repeat(testCase.template_repeat.times);
  }
  throw new Error(`case ${testCase.name} has no template`);
}

function contextFor(testCase: CorpusCase): Record<string, unknown> {
  return { ...(corpus.contexts[testCase.context ?? 'default'] ?? {}) };
}

function allowedFor(testCase: CorpusCase): string[] {
  if (testCase.allowed === 'health_allowed_variables') {
    return corpus.health_allowed_variables;
  }
  if (Array.isArray(testCase.allowed)) {
    return testCase.allowed;
  }
  return corpus.allowed_variables;
}

function versionFor(template: string, allowed: string[] = [], required: string[] = []): PersonaVersion {
  return {
    prompt_template: template,
    variables_schema: Object.fromEntries(
      allowed.map((key) => [key, required.includes(key) ? { required: true } : {}])
    ),
  };
}

describe('plan 87d restricted persona renderer (hardened contract)', () => {
  it('passes the vendored cross-language corpus exactly', () => {
    const payload = runCorpus(corpus);
    expect(payload.results).toHaveLength(corpus.cases.length);

    for (const [index, result] of payload.results.entries()) {
      const expected = corpus.cases[index];
      expect(result.name).toBe(expected.name);
      if (expected.expect.output !== undefined) {
        expect(result.ok, `${expected.name}: ${JSON.stringify(result.error)}`).toBe(true);
        expect(result.output).toBe(expected.expect.output);
      } else if (expected.expect.output_bytes !== undefined) {
        expect(result.ok).toBe(true);
        expect(new TextEncoder().encode(result.output ?? '').length).toBe(expected.expect.output_bytes);
        expect(MAX_RENDERED_BYTES).toBe(expected.expect.output_bytes);
      } else {
        expect(result.ok, expected.name).toBe(false);
        expect(result.error?.code).toBe(expected.expect.error);
        if (expected.expect.token) {
          expect(result.error?.token).toBe(expected.expect.token);
        }
      }
    }
  });

  it('renders the desktop-local context (device.os, workspace.name) and rejects tenant/env', () => {
    const context = {
      device: { os: 'Linux' },
      workspace: { name: 'neuronection' },
      user: { display_name: 'Alex Doe' },
    };
    expect(
      renderPersona(
        versionFor('{{device.os}} in {{workspace.name}} for {{user.display_name}}', [
          'device.os',
          'workspace.name',
          'user.display_name',
        ]),
        context,
        [...DESKTOP_PERSONA_VARIABLES]
      )
    ).toBe('Linux in neuronection for Alex Doe');

    // The pack schema cannot widen the code allowlist.
    expect(() => renderPersona(versionFor('{{tenant.name}}', ['tenant.name']), { tenant: { name: 'x' } }, [...DESKTOP_PERSONA_VARIABLES])).toThrow(
      TemplateError
    );
    expect(() => renderPersona(versionFor('{{env.SECRET}}', ['env.SECRET']), { env: { SECRET: 'x' } }, [...DESKTOP_PERSONA_VARIABLES])).toThrow(
      TemplateError
    );
  });

  it('uses a documented workspace.name fallback instead of process.cwd()', () => {
    const input = {
      now: new Date('2026-12-15T10:00:00.000Z'),
      conversationTitle: 'Chat',
      locale: 'en',
      uiLocale: 'en',
      responseLanguage: 'auto',
    };
    const fallback = buildPersonaVariables(input);
    expect(fallback.workspace).toEqual({ name: 'Desktop' });
    expect(JSON.stringify(fallback)).not.toContain(process.cwd());
    const supplied = buildPersonaVariables({
      ...input,
      context: { workspaceName: '  Client work  ' },
    });
    expect(supplied.workspace).toEqual({ name: 'Client work' });
  });

  it('rejects malicious expressions, filters, traversal, loops and includes', () => {
    const malicious = [
      '{{ 1 + 2 }}',
      '{{ user.first_name | upper }}',
      '{{ cycler.__init__.__globals__.os.popen("id").read() }}',
      '{% for x in user %}loop{% endfor %}',
      '{% include "other.html" %}',
    ];
    for (const template of malicious) {
      const outcome = renderPersonaSafe(versionFor(template), {}, [...DESKTOP_PERSONA_VARIABLES]);
      expect(outcome.ok, template).toBe(false);
      expect(outcome.error?.code).toBe('unsupported_syntax');
    }
  });

  it('refuses the non-server-assigned engine before rendering', () => {
    const jinja = renderPersonaVersionSafe(
      { promptTemplate: 'hi', variablesSchema: {}, templateEngine: 'jinja_sandboxed' },
      {}
    );
    expect(jinja.ok).toBe(false);
    expect(jinja.error?.code).toBe('engine_unavailable');
    const unknown = renderPersonaVersionSafe(
      { promptTemplate: 'hi', variablesSchema: {}, templateEngine: 'nunjucks' },
      {}
    );
    expect(unknown.ok).toBe(false);
    expect(unknown.error?.code).toBe('engine_unavailable');
  });

  it('surfaces a missing required value as a typed result', () => {
    const outcome = renderPersonaSafe(
      versionFor('Hi {{user.first_name}}', ['user.first_name'], ['user.first_name']),
      {},
      [...DESKTOP_PERSONA_VARIABLES]
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.code).toBe('missing_value');
    expect(outcome.error?.token).toBe('user.first_name');
  });

  it('rejects an unpaired surrogate as a typed encoding error', () => {
    const outcome = renderPersonaSafe(
      versionFor('bad \ud800 value'),
      {},
      [...DESKTOP_PERSONA_VARIABLES]
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.code).toBe('invalid_encoding');
  });

  it('falls back to the same persona last-good template, never empty', () => {
    const outcome = renderPersonaWithFallback(
      versionFor('{{nope}}'),
      {},
      [...DESKTOP_PERSONA_VARIABLES],
      versionFor('You are a careful assistant.')
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.output).toBe('You are a careful assistant.');
    expect(outcome.used_fallback).toBe(true);
    expect(outcome.primary_error?.code).toBe('unknown_variable');
  });

  it('does not depend on a Jinja/Nunjucks package', () => {
    const pkg = JSON.parse(readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(names.some((name) => /nunjucks|jinja/i.test(name))).toBe(false);
  });
});
