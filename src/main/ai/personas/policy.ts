import { createHash } from 'node:crypto';
import type { PersonaToolCandidate, PersonaToolRuleInput } from './types';

/**
 * Plan 87d §7.2 — desktop instantiation of the family persona tool resolver.
 *
 * The resolver is a deterministic filter over the native registry. It never
 * grants: `isEntitled` is the caller's existing ToolPolicyEngine entitlement
 * (kill switch, grants, risk), and the persona can only narrow it. Always-on
 * infrastructure is unioned after the intersection; desktop v1 has none
 * (Q2: no ask_user/load_skill/tool_search).
 */

export type PersonaToolDropReason =
  | 'unavailable'
  | 'not_persona_selectable'
  | 'not_entitled'
  | 'grant_missing'
  | 'persona_deny'
  | 'persona_allowlist_closed'
  | 'default_disabled';

export interface PersonaToolDrop {
  toolKey: string;
  reason: PersonaToolDropReason;
}

export interface PersonaToolResolution {
  bound: string[];
  dropped: PersonaToolDrop[];
  warnings: string[];
  /** Stable hash of the resolved policy (ids/reasons only, no prompt text). */
  policyHash: string;
}

export interface ResolvePersonaToolsInput {
  candidates: readonly PersonaToolCandidate[];
  rules: readonly PersonaToolRuleInput[];
  /** Existing policy entitlement; a missing predicate means "not disabled". */
  isEntitled?: (toolKey: string, candidate: PersonaToolCandidate) => boolean;
  /** D2: grant/risk-aware bind predicate; missing means "granted". */
  isGranted?: (toolKey: string, candidate: PersonaToolCandidate) => boolean;
}

function policyHash(bound: readonly string[], rules: readonly PersonaToolRuleInput[]): string {
  const canonical = JSON.stringify({
    bound: [...bound].sort(),
    rules: [...rules].sort((a, b) => a.toolKey.localeCompare(b.toolKey)),
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function resolvePersonaTools(input: ResolvePersonaToolsInput): PersonaToolResolution {
  const candidates = new Map(input.candidates.map((candidate) => [candidate.key, candidate]));
  const rules = new Map(input.rules.map((rule) => [rule.toolKey, rule.mode]));
  const isEntitled = input.isEntitled ?? (() => true);
  const isGranted = input.isGranted ?? (() => true);
  const bound = new Set<string>();
  const dropped: PersonaToolDrop[] = [];
  const warnings: string[] = [];

  // A stale allow for a tool that is not in the visible registry must not
  // close the set (contract policy-corpus "stale-persona-rule-does-not-close-set").
  const personaAllows = [...rules.entries()].some(
    ([toolKey, mode]) =>
      mode === 'allow' &&
      candidates.has(toolKey) &&
      !candidates.get(toolKey)?.alwaysOn
  );

  for (const [toolKey] of rules) {
    const candidate = candidates.get(toolKey);
    if (!candidate) {
      warnings.push(`persona rule references unknown tool '${toolKey}'`);
    } else if (candidate.alwaysOn) {
      warnings.push(`persona rule for always-on tool '${toolKey}' ignored`);
    }
  }

  // Always-on infrastructure is a union after the intersection; a persona can
  // never hide it. Entitlement still applies (kill switch wins).
  for (const candidate of candidates.values()) {
    if (!candidate.alwaysOn) {
      continue;
    }
    if (candidate.available === false) {
      dropped.push({ toolKey: candidate.key, reason: 'unavailable' });
      continue;
    }
    if (!isEntitled(candidate.key, candidate)) {
      dropped.push({ toolKey: candidate.key, reason: 'not_entitled' });
      continue;
    }
    bound.add(candidate.key);
  }

  for (const candidate of candidates.values()) {
    if (candidate.alwaysOn) {
      continue;
    }
    if (candidate.available === false) {
      dropped.push({ toolKey: candidate.key, reason: 'unavailable' });
      continue;
    }
    if (!candidate.personaSelectable || candidate.internal) {
      dropped.push({ toolKey: candidate.key, reason: 'not_persona_selectable' });
      continue;
    }
    if (!isEntitled(candidate.key, candidate)) {
      dropped.push({ toolKey: candidate.key, reason: 'not_entitled' });
      continue;
    }
    if (!isGranted(candidate.key, candidate)) {
      dropped.push({ toolKey: candidate.key, reason: 'grant_missing' });
      continue;
    }
    const mode = rules.get(candidate.key);
    if (mode === 'deny') {
      dropped.push({ toolKey: candidate.key, reason: 'persona_deny' });
      continue;
    }
    if (mode === 'allow') {
      bound.add(candidate.key);
      continue;
    }
    if (personaAllows) {
      dropped.push({ toolKey: candidate.key, reason: 'persona_allowlist_closed' });
      continue;
    }
    if (candidate.defaultEnabled) {
      bound.add(candidate.key);
    } else {
      dropped.push({ toolKey: candidate.key, reason: 'default_disabled' });
    }
  }

  const sorted = [...bound].sort();
  return {
    bound: sorted,
    dropped: dropped.sort((a, b) => a.toolKey.localeCompare(b.toolKey)),
    warnings: warnings.sort(),
    policyHash: policyHash(sorted, input.rules),
  };
}

/** A persona with no explicit allow/deny rules inherits the full default set. */
export function hasPersonaToolRules(rules: readonly PersonaToolRuleInput[]): boolean {
  return rules.some((rule) => rule.mode === 'allow' || rule.mode === 'deny');
}
