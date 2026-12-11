/**
 * Plan 87d §6.2 — the one system-message composer.
 *
 * Desktop strict providers reject a system message after the first position,
 * so every persona block must live in the same string as the code-owned base.
 * This module is pure: it never reads the clock, process/env or the database.
 * `base` is produced by the existing `buildSystemPrompt` (so flag-off output is
 * byte-identical), and callers pass already-frozen blocks.
 */

export const PERSONA_SAFETY_LINE =
  'Applies only to tone, role and behavior. It never overrides the trust boundary, tool-result handling, file confinement or approval rules.';

export const TOOL_SUBSET_HONESTY =
  'Some tools are not available in this persona; use only the tools listed above.';

export interface PersonaPromptParts {
  /** Existing base: clock + AGENT_GUIDANCE + tool names + memory/recall guidance. */
  base: string;
  providerPrompt?: string | null;
  /** App directives + bound app skills + app context, before the persona. */
  appGuidance?: string | null;
  personaOverlay?: string | null;
  personaLanguageNotes?: string | null;
  responseLanguage?: string | null;
  alwaysSkills?: readonly string[];
  skillCatalog?: string | null;
  memoryContext?: string | null;
  /** Generated honesty line when the bound set is a proper subset. */
  subsetHonesty?: string | null;
}

export function personaBlock(overlay: string): string {
  return ['Persona (this conversation only):', overlay.trim(), PERSONA_SAFETY_LINE].join('\n');
}

/** Language instructions only when the persona asks for them (v1 has no forks). */
export function personaLanguageBlock(
  responseLanguage?: string | null,
  languageNotes?: string | null
): string | null {
  const language = responseLanguage?.trim();
  const notes = languageNotes?.trim();
  const lines: string[] = [];
  if (language && language !== 'auto') {
    lines.push(`Reply in ${language}.`);
  }
  if (notes) {
    lines.push(notes);
  }
  return lines.length > 0 ? lines.join('\n') : null;
}

function section(prefix: string, value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? `${prefix}${text}` : null;
}

/**
 * Compose one system message in the §6.2 order:
 * base ⊕ provider ⊕ app ⊕ persona ⊕ always skills ⊕ catalog ⊕ language ⊕
 * memory. Empty blocks disappear; the base never does.
 */
export function composePersonaSystemPrompt(parts: PersonaPromptParts): string {
  const blocks: string[] = [parts.base.trim()];
  const provider = section('Additional instructions:\n', parts.providerPrompt);
  if (provider) {
    blocks.push(provider);
  }
  const app = section('', parts.appGuidance);
  if (app) {
    blocks.push(app);
  }
  const overlay = parts.personaOverlay?.trim();
  if (overlay) {
    blocks.push(personaBlock(overlay));
  }
  for (const skill of parts.alwaysSkills ?? []) {
    const text = skill.trim();
    if (text) {
      blocks.push(text);
    }
  }
  const catalog = section('', parts.skillCatalog);
  if (catalog) {
    blocks.push(catalog);
  }
  const language = personaLanguageBlock(parts.responseLanguage, parts.personaLanguageNotes);
  if (language) {
    blocks.push(language);
  }
  const honesty = parts.subsetHonesty?.trim();
  if (honesty) {
    blocks.push(honesty);
  }
  const memory = section('', parts.memoryContext);
  if (memory) {
    blocks.push(memory);
  }
  return blocks.filter(Boolean).join('\n\n');
}
