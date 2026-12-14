import path from 'node:path';
import os from 'node:os';
import type {
  Persona,
  PersonaLocale,
  PersonaToolRule,
  Prisma,
  PrismaClient,
} from 'generated/prisma/client';
import { localZone } from '@main/ai/tools/native/datetime';
import { DESKTOP_PERSONA_VARIABLES, type PersonaResolveContext, type PersonaSkillDefaultInput } from './types';

/**
 * Plan 87d §6/§8 resolution helpers: variables, version/locale selection.
 * Pure apart from the caller-supplied Prisma client; no process/env reads leak
 * into the renderer (they only feed the allowlisted variable snapshot).
 */

export interface VersionBundle {
  version: Prisma.PersonaVersionGetPayload<{
    include: { locales: true; toolRules: true; skillDefaults: true };
  }>;
}

const VERSION_INCLUDE = {
  locales: true,
  toolRules: true,
  skillDefaults: true,
} as const;

export async function loadVersionById(
  prisma: PrismaClient,
  versionId: string
): Promise<VersionBundle | null> {
  const record = await prisma.personaVersion.findUnique({
    where: { id: versionId },
    include: VERSION_INCLUDE,
  });
  return record ? { version: record } : null;
}

export async function loadLatestPublishedVersion(
  prisma: PrismaClient,
  personaId: string,
  options: { beforeVersion?: number } = {}
): Promise<VersionBundle | null> {
  const version = await prisma.personaVersion.findFirst({
    where: {
      personaId,
      publishedAt: { not: null },
      ...(options.beforeVersion !== undefined ? { version: { lt: options.beforeVersion } } : {}),
    },
    orderBy: { version: 'desc' },
    include: VERSION_INCLUDE,
  });
  return version ? { version } : null;
}

function safeUserInfo(): string {
  try {
    return os.userInfo().username ?? '';
  } catch {
    return '';
  }
}

function weekday(now: Date): string {
  try {
    return new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now);
  } catch {
    return '';
  }
}

function isoDate(now: Date): string {
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isoTime(now: Date): string {
  const hours = `${now.getHours()}`.padStart(2, '0');
  const minutes = `${now.getMinutes()}`.padStart(2, '0');
  return `${hours}:${minutes}`;
}

/** The frozen desktop variable snapshot; only allowlisted keys are emitted. */
export function buildPersonaVariables(input: {
  now: Date;
  conversationTitle: string;
  locale: string;
  uiLocale: string;
  responseLanguage: string;
  context?: PersonaResolveContext;
}): Record<string, unknown> {
  const displayName = input.context?.userDisplayName?.trim() || safeUserInfo();
  const firstName = displayName.split(/\s+/).filter(Boolean)[0] ?? '';
  const timezone = input.context?.timezone?.trim() || localZone();
  // `workspace.name` is in the vendored family variable list, so it must
  // render; desktop has no workspace concept yet, hence the launch directory.
  // Filed as a follow-up (plan 86 W5): either supply a real source or propose
  // dropping the variable from the desktop profile, canonical-first.
  const workspace = input.context?.workspaceName?.trim() || path.basename(process.cwd());
  const variables: Record<string, unknown> = {
    now: input.now.toISOString(),
    today: isoDate(input.now),
    time: isoTime(input.now),
    timezone,
    day_of_week: weekday(input.now),
    locale: input.locale,
    ui_locale: input.uiLocale,
    user: { display_name: displayName, first_name: firstName },
    product: {
      name: input.context?.productName?.trim() || 'Desktop Assistant',
      version: input.context?.productVersion?.trim() || '',
    },
    conversation: { title: input.conversationTitle },
    response_language: input.responseLanguage,
    device: { os: input.context?.deviceOs?.trim() || process.platform },
    workspace: { name: workspace },
  };
  // Belt and braces: the renderer separately enforces the allowlist.
  for (const key of Object.keys(variables)) {
    if (!DESKTOP_PERSONA_VARIABLES.some((allowed) => allowed === key || allowed.startsWith(`${key}.`))) {
      delete variables[key];
    }
  }
  return variables;
}

/** Look for the requested locale, its base tag, then the version default. */
export function selectLocale(
  bundle: VersionBundle,
  requested: string | null | undefined
): { locale: string; row: PersonaLocale | null } {
  const candidates: string[] = [];
  const add = (value: string | null | undefined): void => {
    const normalized = value?.trim();
    if (normalized && !candidates.includes(normalized)) {
      candidates.push(normalized);
    }
  };
  add(requested);
  const requestedTrimmed = requested?.trim();
  if (requestedTrimmed?.includes('-')) {
    add(requestedTrimmed.split('-')[0]);
  }
  add(bundle.version.defaultLocale);
  add('en');

  const published = bundle.version.locales.filter((row) => row.status === 'published');
  for (const locale of candidates) {
    const rows = published
      .filter((row) => row.locale === locale)
      .sort((a, b) => b.revision - a.revision);
    if (rows[0]) {
      return { locale, row: rows[0] };
    }
  }
  return { locale: bundle.version.defaultLocale || 'en', row: null };
}

export function mapToolRules(bundle: VersionBundle): { toolKey: string; mode: 'allow' | 'deny' }[] {
  return bundle.version.toolRules
    .filter((rule): rule is PersonaToolRule & { mode: 'allow' | 'deny' } => rule.mode === 'allow' || rule.mode === 'deny')
    .map((rule) => ({ toolKey: rule.toolKey, mode: rule.mode }))
    .sort((a, b) => a.toolKey.localeCompare(b.toolKey));
}

export function mapSkillDefaults(bundle: VersionBundle): {
  defaults: PersonaSkillDefaultInput[];
  always: string[];
} {
  const defaults: PersonaSkillDefaultInput[] = [];
  for (const skill of [...bundle.version.skillDefaults].sort((a, b) => {
    const byPriority = b.priority - a.priority;
    return byPriority !== 0 ? byPriority : a.skillKey.localeCompare(b.skillKey);
  })) {
    if (skill.activation === 'always') {
      defaults.push({ skillKey: skill.skillKey, activation: 'always', priority: skill.priority });
    } else if (skill.activation === 'available' || skill.activation === 'manual') {
      defaults.push({
        skillKey: skill.skillKey,
        activation: 'off',
        priority: skill.priority,
        unsupportedReason: 'activation_unsupported',
      });
    } else {
      defaults.push({ skillKey: skill.skillKey, activation: 'off', priority: skill.priority });
    }
  }
  return {
    defaults,
    always: defaults.filter((skill) => skill.activation === 'always').map((skill) => skill.skillKey),
  };
}

export function personaStatusAllowsPinned(persona: Persona): boolean {
  // Archived pinned personas keep their last published overlay with a badge;
  // a tombstone (deletedAt) blocks the next send (§6.5).
  return persona.deletedAt === null;
}

export function personaStatusAllowsDefault(persona: Persona): boolean {
  return persona.deletedAt === null && persona.status === 'published';
}
