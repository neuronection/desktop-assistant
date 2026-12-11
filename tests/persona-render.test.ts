import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  MAX_RENDERED_BYTES,
  render,
  renderSafe,
  renderWithFallback,
  runCorpus,
  TemplateError,
} from '@main/ai/personas/render';
import { DESKTOP_PERSONA_VARIABLES } from '@main/ai/personas/types';

interface CorpusCase {
  name: string;
  kind: string;
  template?: string;
  template_repeat?: { text: string; times: number };
  context?: string;
  context_repeat?: { path: string; text: string; times: number };
  allowed?: string[] | string;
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

describe('plan 87d restricted persona renderer', () => {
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
      render(
        '{{device.os}} in {{workspace.name}} for {{user.display_name}}',
        context,
        DESKTOP_PERSONA_VARIABLES
      )
    ).toBe('Linux in neuronection for Alex Doe');

    expect(() => render('{{tenant.name}}', { tenant: { name: 'x' } }, DESKTOP_PERSONA_VARIABLES)).toThrow(
      TemplateError
    );
    expect(() => render('{{env.SECRET}}', { env: { SECRET: 'x' } }, DESKTOP_PERSONA_VARIABLES)).toThrow(
      TemplateError
    );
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
      const outcome = renderSafe(template, {}, DESKTOP_PERSONA_VARIABLES);
      expect(outcome.ok, template).toBe(false);
      expect(outcome.error?.code).toBe('unsupported_syntax');
    }
  });

  it('rejects jinja_sandboxed and unavailable engines at the seam', () => {
    const jinja = renderSafe('hi', {}, DESKTOP_PERSONA_VARIABLES, 'jinja_sandboxed');
    expect(jinja.ok).toBe(false);
    expect(jinja.error?.code).toBe('engine_unavailable');
    const unknown = renderSafe('hi', {}, DESKTOP_PERSONA_VARIABLES, 'nunjucks');
    expect(unknown.ok).toBe(false);
    expect(unknown.error?.code).toBe('invalid_engine');
  });

  it('falls back to the same persona last-good template, never empty', () => {
    const outcome = renderWithFallback(
      '{{nope}}',
      {},
      DESKTOP_PERSONA_VARIABLES,
      'You are a careful assistant.'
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
