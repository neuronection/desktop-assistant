/**
 * Restricted `{{variable}}` renderer — TypeScript source for desktop.
 *
 * Behavioural twin of render.py and render.mjs. No Jinja, no Nunjucks, no new
 * dependency. Production API: `renderPersona(version, context, codeAllowlist)`
 * derives the allowed set from the pack's `variables_schema` ∩ the code
 * allowlist; the low-level `renderTemplate` is internal (corpus/tests).
 *
 * Dialect: literal text + `{{ dotted.path }}` only. Explicit whitespace class
 * `[ \t\n\r\f\v]`. Caps: 8 KiB template, 16 KiB rendered, 100 substitutions;
 * the rendered cap is enforced while building.
 */

import { readFileSync } from "node:fs";

export const MAX_TEMPLATE_BYTES = 8 * 1024;
export const MAX_RENDERED_BYTES = 16 * 1024;
export const MAX_SUBSTITUTIONS = 100;
export const MAX_SEED_STATEMENTS = 100;

const TOKEN_RE = /\{\{[ \t\n\r\f\v]*([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)[ \t\n\r\f\v]*\}\}/g;
const UNSUPPORTED_MARKERS = ["{{", "{%", "{#"];
const MISSING = Symbol("missing");
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true });

export type TemplateErrorCode =
  | "invalid_template"
  | "template_too_large"
  | "too_many_substitutions"
  | "unknown_variable"
  | "unsupported_syntax"
  | "unsupported_value_type"
  | "missing_value"
  | "invalid_encoding"
  | "invalid_persona"
  | "engine_unavailable"
  | "render_failed";

export class TemplateError extends Error {
  readonly code: TemplateErrorCode;
  readonly token: string | null;

  constructor(code: TemplateErrorCode, message: string, token: string | null = null) {
    super(message);
    this.name = "TemplateError";
    this.code = code;
    this.token = token;
  }

  asDict(): { code: string; message: string; token?: string } {
    const payload: { code: string; message: string; token?: string } = {
      code: this.code,
      message: this.message,
    };
    if (this.token !== null) payload.token = this.token;
    return payload;
  }
}

export interface RenderOutcome {
  ok: boolean;
  output: string | null;
  error?: { code: string; message: string; token?: string };
  used_fallback?: boolean;
  primary_error?: { code: string; message: string; token?: string };
}

export interface PersonaVersion {
  prompt_template: string;
  variables_schema?: Record<string, { required?: boolean }>;
}

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (index + 1 >= value.length || next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function checkEncoding(value: string): void {
  if (hasLoneSurrogate(value)) {
    throw new TemplateError(
      "invalid_encoding",
      "template or value contains an unpaired surrogate",
    );
  }
}

function byteSize(value: string): number {
  checkEncoding(value);
  return encoder.encode(value).length;
}

function rejectUnparsed(template: string, spans: Array<[number, number]>): void {
  let last = 0;
  for (const [start, end] of spans) {
    const fragment = template.slice(last, start);
    if (UNSUPPORTED_MARKERS.some((marker) => fragment.includes(marker))) {
      throw new TemplateError(
        "unsupported_syntax",
        "template contains syntax outside the restricted {{variable}} dialect",
      );
    }
    last = end;
  }
  const tail = template.slice(last);
  if (UNSUPPORTED_MARKERS.some((marker) => tail.includes(marker))) {
    throw new TemplateError(
      "unsupported_syntax",
      "template contains syntax outside the restricted {{variable}} dialect",
    );
  }
}

function validateTemplate(template: string, allowedKeys: string[]): void {
  if (typeof template !== "string") {
    throw new TemplateError("invalid_template", "template must be a string");
  }
  if (byteSize(template) > MAX_TEMPLATE_BYTES) {
    throw new TemplateError(
      "template_too_large",
      `template exceeds the ${MAX_TEMPLATE_BYTES}-byte size limit`,
    );
  }
  const allowed = new Set(allowedKeys);
  TOKEN_RE.lastIndex = 0;
  const matches = Array.from(template.matchAll(TOKEN_RE));
  if (matches.length > MAX_SUBSTITUTIONS) {
    throw new TemplateError(
      "too_many_substitutions",
      `template exceeds the ${MAX_SUBSTITUTIONS}-substitution limit`,
    );
  }
  for (const match of matches) {
    const name = match[1];
    if (!allowed.has(name)) {
      throw new TemplateError(
        "unknown_variable",
        `unknown template variable '${name}'`,
        name,
      );
    }
  }
  rejectUnparsed(
    template,
    matches.map((match) => [match.index ?? 0, (match.index ?? 0) + match[0].length]),
  );
}

function lookup(context: Record<string, unknown> | null | undefined, name: string): unknown {
  let node: unknown = context ?? {};
  for (const part of name.split(".")) {
    if (
      node === null ||
      typeof node !== "object" ||
      !Object.prototype.hasOwnProperty.call(node, part)
    ) {
      return MISSING;
    }
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

function formatExponential(value: number): string {
  const [rawMantissa, rawExponent] = value.toExponential(15).split("e");
  const mantissa = rawMantissa.replace(/0+$/, "").replace(/\.$/, "");
  const exponent = Number(rawExponent);
  const sign = exponent >= 0 ? "+" : "-";
  return `${mantissa}e${sign}${Math.abs(exponent)}`;
}

function formatNumber(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (!Number.isFinite(value)) return value > 0 ? "Infinity" : "-Infinity";
  if (value === 0) return "0";
  const absolute = Math.abs(value);
  if (Number.isInteger(value)) {
    if (absolute < 1e21) return value.toFixed(0);
    return formatExponential(value);
  }
  if (absolute < 1e-6 || absolute >= 1e21) return formatExponential(value);
  return String(value);
}

function stringify(value: unknown, token: string): string {
  if (value === MISSING || value === null || value === undefined) return "";
  if (typeof value === "string") {
    checkEncoding(value);
    return value;
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return formatNumber(value);
  throw new TemplateError(
    "unsupported_value_type",
    `template variable '${token}' has a non-scalar value`,
    token,
  );
}

function truncateUtf8(bytes: Uint8Array, max: number): Uint8Array {
  if (bytes.length <= max) return bytes;
  let end = max;
  let index = end - 1;
  while (index >= 0 && (bytes[index] & 0xc0) === 0x80) index -= 1;
  const lead = bytes[index];
  let needed = 1;
  if ((lead & 0x80) === 0) needed = 1;
  else if ((lead & 0xe0) === 0xc0) needed = 2;
  else if ((lead & 0xf0) === 0xe0) needed = 3;
  else if ((lead & 0xf8) === 0xf0) needed = 4;
  if (index + needed > end) end = index;
  return bytes.subarray(0, end);
}

function appendBudget(parts: string[], text: string, state: { total: number }): boolean {
  if (state.total >= MAX_RENDERED_BYTES) return true;
  checkEncoding(text);
  const bytes = encoder.encode(text);
  const remaining = MAX_RENDERED_BYTES - state.total;
  if (bytes.length >= remaining) {
    parts.push(decoder.decode(truncateUtf8(bytes, remaining)));
    state.total = MAX_RENDERED_BYTES;
    return true;
  }
  parts.push(text);
  state.total += bytes.length;
  return false;
}

function renderTemplate(
  template: string,
  context: Record<string, unknown> | null | undefined,
  allowed: string[],
  required: string[] = [],
): string {
  validateTemplate(template, allowed);
  const values = context ?? {};
  for (const token of [...required].sort()) {
    if (!allowed.includes(token)) continue;
    const value = lookup(values, token);
    if (value === MISSING || value === null || value === undefined) {
      throw new TemplateError(
        "missing_value",
        `required template variable '${token}' has no value`,
        token,
      );
    }
  }
  const parts: string[] = [];
  const state = { total: 0 };
  let last = 0;
  TOKEN_RE.lastIndex = 0;
  for (const match of template.matchAll(TOKEN_RE)) {
    const start = match.index ?? 0;
    if (appendBudget(parts, template.slice(last, start), state)) return parts.join("");
    const token = match[1];
    if (appendBudget(parts, stringify(lookup(values, token), token), state)) {
      return parts.join("");
    }
    last = start + match[0].length;
  }
  appendBudget(parts, template.slice(last), state);
  return parts.join("");
}

export function renderPersona(
  version: PersonaVersion,
  context: Record<string, unknown> | null | undefined,
  codeAllowlist: string[],
): string {
  if (!version || typeof version !== "object") {
    throw new TemplateError("invalid_persona", "persona version must be an object");
  }
  const variables = version.variables_schema ?? {};
  const allow = new Set(codeAllowlist || []);
  const allowed = Object.keys(variables).filter((key) => allow.has(key));
  const required = allowed.filter((key) => variables[key]?.required === true);
  return renderTemplate(version.prompt_template, context, allowed, required);
}

export function renderPersonaSafe(
  version: PersonaVersion,
  context: Record<string, unknown> | null | undefined,
  codeAllowlist: string[],
): RenderOutcome {
  try {
    return { ok: true, output: renderPersona(version, context, codeAllowlist) };
  } catch (error) {
    if (error instanceof TemplateError) {
      return { ok: false, output: null, error: error.asDict() };
    }
    throw error;
  }
}

export function renderPersonaWithFallback(
  version: PersonaVersion,
  context: Record<string, unknown> | null | undefined,
  codeAllowlist: string[],
  fallbackVersion: PersonaVersion | null | undefined,
): RenderOutcome {
  const first = renderPersonaSafe(version, context, codeAllowlist);
  if (first.ok) return first;
  if (fallbackVersion === null || fallbackVersion === undefined) return first;
  const second = renderPersonaSafe(fallbackVersion, context, codeAllowlist);
  second.used_fallback = true;
  second.primary_error = first.error;
  return second;
}

/** Engineer seed rendering is Python-only; there is no JS template engine. */
export function renderEngineerSeed(): never {
  throw new TemplateError(
    "engine_unavailable",
    "engineer seed rendering is Python-only",
  );
}

function expandTemplate(testCase: {
  template?: string;
  template_repeat?: { text: string; times: number };
  name?: string;
}): string {
  if (typeof testCase.template === "string") return testCase.template;
  const repeat = testCase.template_repeat;
  if (repeat && typeof repeat.text === "string" && Number.isInteger(repeat.times)) {
    return repeat.text.repeat(repeat.times);
  }
  throw new Error(`case '${testCase.name || "?"}' has no template or template_repeat`);
}

function parseNumberLiteral(literal: string): number {
  if (literal === "NaN") return Number.NaN;
  if (literal === "Infinity") return Number.POSITIVE_INFINITY;
  if (literal === "-Infinity") return Number.NEGATIVE_INFINITY;
  if (literal === "-0") return -0;
  return Number(literal);
}

function buildContext(
  corpus: { contexts?: Record<string, Record<string, unknown>> },
  testCase: {
    context?: string;
    context_repeat?: { path: string; text: string; times: number };
    context_number?: { path: string; literal: string };
  },
): Record<string, unknown> {
  const context = { ...((corpus.contexts || {})[testCase.context || "default"] || {}) };
  const repeat = testCase.context_repeat;
  if (repeat && typeof repeat.path === "string" && Number.isInteger(repeat.times)) {
    const parts = repeat.path.split(".");
    let node: Record<string, unknown> = context;
    for (const part of parts.slice(0, -1)) {
      const child = node[part];
      if (child === null || typeof child !== "object") node[part] = {};
      node = node[part] as Record<string, unknown>;
    }
    node[parts[parts.length - 1]] = repeat.text.repeat(repeat.times);
  }
  const numeric = testCase.context_number;
  if (numeric && typeof numeric.path === "string") {
    const parts = numeric.path.split(".");
    let node: Record<string, unknown> = context;
    for (const part of parts.slice(0, -1)) {
      const child = node[part];
      if (child === null || typeof child !== "object") node[part] = {};
      node = node[part] as Record<string, unknown>;
    }
    node[parts[parts.length - 1]] = parseNumberLiteral(numeric.literal);
  }
  return context;
}

function resolveAllowed(
  corpus: { allowed_variables?: string[]; health_allowed_variables?: string[]; [key: string]: unknown },
  testCase: { allowed?: string[] | string },
): string[] {
  const allowed = testCase.allowed ?? corpus.allowed_variables ?? [];
  if (typeof allowed === "string") {
    return (corpus[allowed] as string[] | undefined) || [];
  }
  return allowed;
}

export function runCorpus(corpus: {
  cases?: Array<{
    name: string;
    template?: string;
    template_repeat?: { text: string; times: number };
    context?: string;
    context_repeat?: { path: string; text: string; times: number };
    context_number?: { path: string; literal: string };
    allowed?: string[] | string;
    required?: string[];
  }>;
  contexts?: Record<string, Record<string, unknown>>;
  allowed_variables?: string[];
  health_allowed_variables?: string[];
  [key: string]: unknown;
}): { results: Array<{ name: string } & RenderOutcome> } {
  const results: Array<{ name: string } & RenderOutcome> = [];
  for (const testCase of corpus.cases || []) {
    const context = buildContext(corpus, testCase);
    const allowed = resolveAllowed(corpus, testCase);
    const required = testCase.required || [];
    let outcome: RenderOutcome;
    try {
      outcome = {
        ok: true,
        output: renderTemplate(expandTemplate(testCase), context, allowed, required),
      };
    } catch (error) {
      if (error instanceof TemplateError) {
        outcome = { ok: false, output: null, error: error.asDict() };
      } else {
        outcome = {
          ok: false,
          output: null,
          error: { code: "corpus_error", message: String(error) },
        };
      }
    }
    results.push({ name: testCase.name, ...outcome });
  }
  return { results };
}

function selfTest(): number {
  const checks: Array<[string, boolean]> = [
    ["plain text", renderPersona({ prompt_template: "hello" }, {}, []) === "hello"],
    [
      "single var",
      renderPersona(
        {
          prompt_template: "Hi {{user.name}}",
          variables_schema: { "user.name": { required: true } },
        },
        { user: { name: "Alex" } },
        ["user.name"],
      ) === "Hi Alex",
    ],
    ["trim", renderPersona({ prompt_template: "{{  now  }}", variables_schema: { now: {} } }, { now: "x" }, ["now"]) === "x"],
    ["bool", renderPersona({ prompt_template: "{{flag}}", variables_schema: { flag: {} } }, { flag: true }, ["flag"]) === "true"],
    ["empty", renderPersona({ prompt_template: "" }, {}, []) === ""],
  ];
  let failed = 0;
  for (const [name, ok] of checks) {
    console.log(`  ${ok ? "ok" : "FAIL"}: ${name}`);
    if (!ok) failed += 1;
  }
  try {
    renderPersona(
      { prompt_template: "{{nope}}", variables_schema: { nope: {} } },
      {},
      [],
    );
    console.log("  FAIL: unknown variable accepted");
    failed += 1;
  } catch (error) {
    console.log(`  ok: unknown variable rejected (${(error as TemplateError).code})`);
  }
  return failed === 0 ? 0 : 1;
}

function main(argv: string[]): number {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log("usage: node render.ts [--corpus FILE --json] [--self-test] [--check]");
    return 0;
  }
  if (args.includes("--self-test")) return selfTest();
  const corpusIndex = args.indexOf("--corpus");
  if (corpusIndex >= 0) {
    const path = args[corpusIndex + 1];
    if (!path) {
      console.error("--corpus needs a path");
      return 2;
    }
    try {
      const corpus = JSON.parse(readFileSync(path, "utf8"));
      const payload = runCorpus(corpus);
      if (args.includes("--json")) {
        process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
      } else {
        for (const result of payload.results) {
          console.log(`${result.name}: ${result.ok ? "ok" : result.error?.code}`);
        }
      }
      return 0;
    } catch (error) {
      console.error(`render.ts: ${(error as Error).message}`);
      return 2;
    }
  }
  console.log(
    renderPersona(
      {
        prompt_template: "Hello, {{user.first_name}}!",
        variables_schema: { "user.first_name": { required: true } },
      },
      { user: { first_name: "world" } },
      ["user.first_name"],
    ),
  );
  return 0;
}

const nodeProcess = (globalThis as { process?: { argv: string[]; exit: (code?: number) => never; stdout: { write: (value: string) => void } } }).process;
const isDirect =
  nodeProcess !== undefined &&
  Array.isArray(nodeProcess.argv) &&
  typeof nodeProcess.argv[1] === "string" &&
  (nodeProcess.argv[1].endsWith("render.ts") || nodeProcess.argv[1].endsWith("render.mjs"));

if (isDirect && nodeProcess) {
  nodeProcess.exit(main(nodeProcess.argv));
}
