#!/usr/bin/env node
// Static extraction of the English TEXT dictionary (plan 73 §8.6).
//
// Reads src/shared/constants/text.ts through the TypeScript parser and copies
// every string-valued property of the dictionary object into
// src/shared/i18n/dictionaries/en.json. Nothing is transpiled or evaluated:
// only the AST is walked, so a typo or an import side effect cannot run.
//
//   node scripts/translations/extract-text.mjs            # write en.json
//   node scripts/translations/extract-text.mjs --verify   # fail when stale
//   node scripts/translations/extract-text.mjs --count    # print key count
//
// Exit codes: 0 ok · 1 stale/parse failure.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = join(ROOT, 'src', 'shared', 'constants', 'text.ts');
const OUT = join(ROOT, 'src', 'shared', 'i18n', 'dictionaries', 'en.json');
const DICTIONARY_NAMES = new Set(['TEXT_EN', 'TEXT_SOURCE', 'TEXT']);

const args = new Set(process.argv.slice(2));
const verify = args.has('--verify') || args.has('--check');
const countOnly = args.has('--count');

function fail(message) {
  console.error(`extract-text: ${message}`);
  process.exit(1);
}

function unwrap(node) {
  let current = node;
  while (
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isParenthesizedExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function readDictionary(text) {
  const source = ts.createSourceFile(SOURCE, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = null;

  const visit = (node) => {
    if (!found && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && DICTIONARY_NAMES.has(node.name.text)) {
      const initializer = node.initializer ? unwrap(node.initializer) : null;
      if (initializer && ts.isObjectLiteralExpression(initializer)) {
        found = { name: node.name.text, object: initializer };
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  if (!found) {
    fail(`no ${[...DICTIONARY_NAMES].join('/')} object literal in ${relative(ROOT, SOURCE)}`);
  }

  const entries = new Map();
  for (const property of found.object.properties) {
    if (!ts.isPropertyAssignment(property)) {
      fail(`unsupported property form at ${relative(ROOT, SOURCE)}:${source.getLineAndCharacterOfPosition(property.pos).line + 1}`);
    }
    const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : null;
    if (!name) {
      fail(`unsupported property name at ${relative(ROOT, SOURCE)}:${source.getLineAndCharacterOfPosition(property.pos).line + 1}`);
    }
    if (entries.has(name)) {
      fail(`duplicate key ${name}`);
    }
    const value = unwrap(property.initializer);
    if (!ts.isStringLiteral(value) && !ts.isNoSubstitutionTemplateLiteral(value)) {
      fail(`key ${name} is not a string literal (line ${source.getLineAndCharacterOfPosition(property.pos).line + 1})`);
    }
    entries.set(name, value.text);
  }
  if (entries.size === 0) {
    fail('dictionary object is empty');
  }
  return Object.fromEntries([...entries.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

function serialize(dictionary) {
  return `${JSON.stringify(dictionary, null, 2)}\n`;
}

const sourceText = readFileSync(SOURCE, 'utf8');
const dictionary = readDictionary(sourceText);
const serialized = serialize(dictionary);

if (countOnly) {
  console.log(String(Object.keys(dictionary).length));
  process.exit(0);
}

let existing = null;
try {
  existing = readFileSync(OUT, 'utf8');
} catch {
  existing = null;
}

if (verify) {
  if (existing === serialized) {
    console.log(`en.json is current (${Object.keys(dictionary).length} keys)`);
    process.exit(0);
  }
  let previous = {};
  try {
    previous = existing ? JSON.parse(existing) : {};
  } catch {
    fail('en.json is not valid JSON');
  }
  const added = Object.keys(dictionary).filter((key) => !(key in previous));
  const removed = Object.keys(previous).filter((key) => !(key in dictionary));
  const changed = Object.keys(dictionary).filter((key) => key in previous && previous[key] !== dictionary[key]);
  console.error(
    `en.json is stale: ${added.length} added, ${removed.length} removed, ${changed.length} changed ` +
      `(source ${Object.keys(dictionary).length})`
  );
  for (const key of added.slice(0, 10)) console.error(`  + ${key}`);
  for (const key of removed.slice(0, 10)) console.error(`  - ${key}`);
  for (const key of changed.slice(0, 10)) console.error(`  ~ ${key}`);
  process.exit(1);
}

writeFileSync(OUT, serialized);
console.log(`wrote ${relative(ROOT, OUT)} (${Object.keys(dictionary).length} keys)`);
