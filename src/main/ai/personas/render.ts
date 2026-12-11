/**
 * Restricted `{{variable}}` renderer — TypeScript source for desktop.
 *
 * Behavioural twin of render.py and render.mjs. No Jinja, no Nunjucks, no new
 * dependency: literal text + `{{ dotted.path }}` only. corpus.json is the
 * parity wall; the gate runs it through render.py, render.mjs and this file
 * (Node erases the types) and requires identical results.
 *
 * Caps: 8 KiB template, 16 KiB rendered, 100 substitutions.
 */

import { readFileSync } from "node:fs";

export const MAX_TEMPLATE_BYTES = 8 * 1024;
export const MAX_RENDERED_BYTES = 16 * 1024;
export const MAX_SUBSTITUTIONS = 100;
export const DEFAULT_ENGINE = "restricted";
export const ENGINES: readonly string[] = Object.freeze(["restricted", "jinja_sandboxed"]);

const TOKEN_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*\}\}/g;
const UNSUPPORTED_MARKERS = ["{{", "{%", "{#"];
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true });

export type TemplateErrorCode =
  | "invalid_template"
  | "template_too_large"
  | "too_many_substitutions"
  | "unknown_variable"
  | "unsupported_syntax"
  | "unsupported_value_type"
  | "invalid_engine"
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

function byteSize(value: string): number {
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

export function validateTemplate(template: string, allowedKeys: Iterable<string>): void {
  if (typeof template !== "string") {
    throw new TemplateError("invalid_template", "template must be a string");
  }
  if (byteSize(template) > MAX_TEMPLATE_BYTES) {
    throw new TemplateError(
      "template_too_large",
      `template exceeds the ${MAX_TEMPLATE_BYTES}-byte size limit`,
    );
  }
  const allowed = new Set(allowedKeys || []);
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
      return null;
    }
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

function stringify(value: unknown, token: string): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    return Number.isFinite(value) && Number.isInteger(value) ? String(value) : String(value);
  }
  throw new TemplateError(
    "unsupported_value_type",
    `template variable '${token}' has a non-scalar value`,
    token,
  );
}

function truncateUtf8(rendered: string): string {
  const bytes = encoder.encode(rendered);
  if (bytes.length <= MAX_RENDERED_BYTES) return rendered;
  let end = MAX_RENDERED_BYTES;
  let index = end - 1;
  while (index >= 0 && (bytes[index] & 0xc0) === 0x80) index -= 1;
  const lead = bytes[index];
  let needed = 1;
  if ((lead & 0x80) === 0) needed = 1;
  else if ((lead & 0xe0) === 0xc0) needed = 2;
  else if ((lead & 0xf0) === 0xe0) needed = 3;
  else if ((lead & 0xf8) === 0xf0) needed = 4;
  if (index + needed > end) end = index;
  return decoder.decode(bytes.subarray(0, end));
}

export function render(
  template: string,
  context: Record<string, unknown> | null | undefined,
  allowedKeys: Iterable<string>,
  engine: string = DEFAULT_ENGINE,
): string {
  if (!ENGINES.includes(engine)) {
    throw new TemplateError("invalid_engine", `unknown template engine '${engine}'`);
  }
  if (engine === "jinja_sandboxed") {
    throw new TemplateError(
      "engine_unavailable",
      "jinja_sandboxed is a Python-only engineer-seed seam",
    );
  }
  validateTemplate(template, allowedKeys);
  TOKEN_RE.lastIndex = 0;
  const text = template.replace(TOKEN_RE, (_match, token: string) =>
    stringify(lookup(context, token), token),
  );
  return truncateUtf8(text);
}

export function renderSafe(
  template: string,
  context: Record<string, unknown> | null | undefined,
  allowedKeys: Iterable<string>,
  engine: string = DEFAULT_ENGINE,
): RenderOutcome {
  try {
    return { ok: true, output: render(template, context, allowedKeys, engine) };
  } catch (error) {
    if (error instanceof TemplateError) {
      return { ok: false, output: null, error: error.asDict() };
    }
    throw error;
  }
}

export function renderWithFallback(
  template: string,
  context: Record<string, unknown> | null | undefined,
  allowedKeys: Iterable<string>,
  fallbackTemplate: string | null | undefined,
  engine: string = DEFAULT_ENGINE,
): RenderOutcome {
  const first = renderSafe(template, context, allowedKeys, engine);
  if (first.ok) return first;
  if (fallbackTemplate === null || fallbackTemplate === undefined) return first;
  const second = renderSafe(fallbackTemplate, context, allowedKeys, engine);
  second.used_fallback = true;
  second.primary_error = first.error;
  return second;
}

function expandTemplate(testCase: { template?: string; template_repeat?: { text: string; times: number }; name?: string }): string {
  if (typeof testCase.template === "string") return testCase.template;
  const repeat = testCase.template_repeat;
  if (repeat && typeof repeat.text === "string" && Number.isInteger(repeat.times)) {
    return repeat.text.repeat(repeat.times);
  }
  throw new Error(`case '${testCase.name || "?"}' has no template or template_repeat`);
}

function buildContext(
  corpus: { contexts?: Record<string, Record<string, unknown>> },
  testCase: { context?: string; context_repeat?: { path: string; text: string; times: number } },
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
    allowed?: string[] | string;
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
    let outcome: RenderOutcome;
    try {
      outcome = renderSafe(expandTemplate(testCase), context, allowed);
    } catch (error) {
      outcome = {
        ok: false,
        output: null,
        error: { code: "corpus_error", message: String(error) },
      };
    }
    results.push({ name: testCase.name, ...outcome });
  }
  return { results };
}

function selfTest(): number {
  const checks: Array<[string, boolean]> = [
    ["plain text", render("hello", {}, []) === "hello"],
    ["single var", render("Hi {{user.name}}", { user: { name: "Alex" } }, ["user.name"]) === "Hi Alex"],
    ["trim", render("{{  now  }}", { now: "x" }, ["now"]) === "x"],
    ["bool", render("{{flag}}", { flag: true }, ["flag"]) === "true"],
    ["empty", render("", {}, []) === ""],
  ];
  let failed = 0;
  for (const [name, ok] of checks) {
    console.log(`  ${ok ? "ok" : "FAIL"}: ${name}`);
    if (!ok) failed += 1;
  }
  try {
    render("{{nope}}", {}, []);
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
  console.log(render("Hello, {{user.first_name}}!", { user: { first_name: "world" } }, ["user.first_name"]));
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
