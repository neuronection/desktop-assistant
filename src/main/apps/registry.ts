import type { AppConfig } from '@shared/config/AppConfig';
import {
  validateManifest,
  validatePackConfig,
  type ImportMiniAppResult,
  type MiniAppsState,
  type MiniAppSaveConfigResult,
  type MiniAppSetEnabledResult,
  type MiniAppRuleBindingView,
  type PackLaunchOptionView,
  type MiniAppsSettings,
  type MiniAppView,
  type PackKind,
  type PackRuleListId,
  type PackValidationIssue,
  type ValidatedPack,
  type ValidatePackOptions,
  SANDBOX_DISABLE_REASON_PREFIX,
} from '@shared/app-pack';
import { projectImportedEnvelope } from '@shared/app-pack/mapping';
import { t2IsolationBlockReason, t2IsolationBlocksImports } from './isolation';
import type { AppInstanceStatus } from '@shared/status';
import { getLocale } from '@shared/i18n';

export interface InstalledMiniApp {
  manifest: unknown;
  origin: { kind: 'bundled' | 'imported'; path?: string; importedAt?: number };
  digest: string;
  enabled: boolean;
  error?: string;
  config?: Record<string, unknown>;
}

export interface MiniAppRegistryDeps {
  config(): AppConfig;
  updateMiniApps(patch: Partial<MiniAppsSettings>): Promise<void>;
  now(): number;
  sha256(input: string): string;
  t2Isolation(): string;
  status?: {
    record(input: {
      appId: string;
      kind: 'tool' | 'mcp' | 'pack';
      status: AppInstanceStatus;
      error?: string | null;
      at?: number;
    }): Promise<void>;
  };
}

export function formatPackIssues(issues: PackValidationIssue[], cap = 3): string {
  const head = issues.slice(0, cap).map((issue) => `${issue.path}: ${issue.message}`);
  const tail = issues.length > cap ? ` (+${issues.length - cap} more)` : '';
  return `${head.join('; ')}${tail}`;
}

type PackManifestI18n = { i18n?: { defaultLocale: string; locales: Record<string, Record<string, string>> } };

/**
 * Pack strings for the active UI locale, merged over the pack's declared
 * default locale (plan 73 §8.6) — a pack without the locale stays readable.
 */
export function packStrings(manifest: PackManifestI18n, locale: string = getLocale()): Record<string, string> {
  const i18n = manifest.i18n;
  if (!i18n?.defaultLocale) {
    return {};
  }
  const fallback = i18n.locales?.[i18n.defaultLocale] ?? {};
  const requested = i18n.locales?.[locale];
  return requested ? { ...fallback, ...requested } : fallback;
}

function label(manifest: PackManifestI18n, key: string, locale: string = getLocale()): string | undefined {
  return packStrings(manifest, locale)[key] ?? undefined;
}

function configFieldViews(pack: ValidatedPack, localeCode: string = getLocale()): MiniAppView['configFields'] {
  const schema = pack.manifest.configSchema;
  if (!schema) {
    return [];
  }
  const locale = packStrings(pack.manifest, localeCode);
  return Object.entries(schema.properties).map(([name, field]) => {
    const label = locale[`config.${name}`];
    const description = locale[`config.${name}.description`];
    const base = {
      name,
      ...(typeof label === 'string' && label.length > 0 ? { label } : {}),
      ...(typeof description === 'string' && description.length > 0 ? { description } : {}),
    };
    if (field.type === 'string') {
      return {
        ...base,
        type: 'string' as const,
        ...(field.enum ? { enum: field.enum } : {}),
        ...(field.default !== undefined ? { default: field.default } : {}),
        ...(field.pattern !== undefined ? { pattern: field.pattern } : {}),
      };
    }
    if (field.type === 'number') {
      return {
        ...base,
        type: 'number' as const,
        ...(field.default !== undefined ? { default: field.default } : {}),
        ...(field.minimum !== undefined ? { minimum: field.minimum } : {}),
        ...(field.maximum !== undefined ? { maximum: field.maximum } : {}),
      };
    }
    if (field.type === 'boolean') {
      return { ...base, type: 'boolean' as const, ...(field.default !== undefined ? { default: field.default } : {}) };
    }
    return {
      ...base,
      type: 'array' as const,
      ...(field.default !== undefined ? { default: field.default } : {}),
      ...(field.minItems !== undefined ? { minItems: field.minItems } : {}),
      ...(field.maxItems !== undefined ? { maxItems: field.maxItems } : {}),
    };
  });
}

const RULE_LIST_ORDER: PackRuleListId[] = ['veto', 'keep', 'ask', 'candidate'];

/**
 * Rule-binding introspection (plan 51 S2.2): every classify rule whose
 * `when` is a `matches-any` leaf with `valueSignal: config.<key>` where
 * the config schema declares the key as array-of-string. Pack-agnostic
 * by construction — imported packs resolve identically.
 */
function ruleBindingViews(pack: ValidatedPack, localeCode: string = getLocale()): MiniAppRuleBindingView[] {
  if (pack.manifest.kind !== 'assessment') {
    return [];
  }
  const schema = pack.manifest.configSchema;
  if (!schema) {
    return [];
  }
  const locale = packStrings(pack.manifest, localeCode);
  const bindings: MiniAppRuleBindingView[] = [];
  for (const list of RULE_LIST_ORDER) {
    for (const rule of pack.manifest.run.classify[list] ?? []) {
      const when = rule.when;
      if (!('op' in when) || when.op !== 'matches-any') {
        continue;
      }
      const valueSignal = 'valueSignal' in when ? when.valueSignal : undefined;
      if (typeof valueSignal !== 'string' || !valueSignal.startsWith('config.')) {
        continue;
      }
      const key = valueSignal.slice('config.'.length);
      const field = schema.properties[key];
      if (!field || field.type !== 'array' || field.items.type !== 'string') {
        continue;
      }
      const label = locale[`rule.${rule.id}`];
      bindings.push({
        ruleId: rule.id,
        list,
        configKey: key,
        label: typeof label === 'string' && label.length > 0 ? label : rule.id,
      });
    }
  }
  return bindings;
}

function launchOptionViews(pack: ValidatedPack, localeCode: string = getLocale()): PackLaunchOptionView[] {
  const declared = pack.manifest.launch?.options;
  if (!Array.isArray(declared) || declared.length === 0) {
    return [];
  }
  const locale = packStrings(pack.manifest, localeCode);
  const labelFor = (key: string | undefined, fallback: string): string => {
    const label = key !== undefined ? locale[key] : undefined;
    return typeof label === 'string' && label.length > 0 ? label : fallback;
  };
  return declared.map((option) => ({
    id: option.id,
    label: labelFor(option.labelKey, option.id),
    type: option.type,
    ...(Array.isArray(option.choices)
      ? { choices: option.choices.map((choice) => ({ value: choice.value, label: labelFor(choice.labelKey, choice.value) })) }
      : option.choices !== undefined
        ? { vocabulary: { ...option.choices } }
        : {}),
    ...(option.configKey !== undefined ? { configKey: option.configKey } : {}),
    ...(option.required !== undefined ? { required: option.required } : {}),
    ...(option.default !== undefined ? { default: option.default } : {}),
  }));
}

/**
 * Installed mini-app packs (plan 26 S1): install/enable/disable/remove,
 * digest + origin, apiVersion negotiation and the ToolAppService-style boot
 * self-disable pipeline. Validation itself lives in the ONE shared
 * validator (`@shared/app-pack`) — this registry never re-implements it.
 */
export class MiniAppRegistry {
  constructor(private readonly deps: MiniAppRegistryDeps) {}

  private settings(): MiniAppsSettings {
    const settings = this.deps.config().miniApps;
    return { ...settings, removedBundled: settings.removedBundled ?? [] };
  }

  private locate(id: string): InstalledMiniApp | undefined {
    return this.settings().packs.find((pack) => (pack.manifest as { id?: unknown })?.id === id);
  }

  /** One installed pack record (the docs IPC's read path — the docs
   * module owns all filesystem law; this only resolves the record). */
  getInstalled(id: string): InstalledMiniApp | undefined {
    return this.locate(id);
  }

  private async persist(packs: InstalledMiniApp[]): Promise<void> {
    await this.deps.updateMiniApps({ packs });
  }

  private validateOptions(installed: InstalledMiniApp): ValidatePackOptions {
    const bundled = installed.origin.kind === 'bundled';
    return {
      bundled,
      ...(bundled ? {} : this.isSandboxed(installed) ? { sandboxed: true } : {}),
    };
  }

  /**
   * Tier-2 provenance (ADR-0030 / charter tierProvenance): an imported
   * pack landed by the sources pipeline (content path set) whose content
   * carries a root entry path. Never manifest-claimed alone — the content
   * path only exists for pipeline installs.
   */
  isSandboxed(installed: InstalledMiniApp): boolean {
    return (
      installed.origin.kind === 'imported' &&
      typeof installed.origin.path === 'string' &&
      installed.origin.path.length > 0 &&
      (installed.manifest as { entry?: unknown }).entry !== undefined
    );
  }

  private validateInstalled(installed: InstalledMiniApp): { ok: true; pack: ValidatedPack } | { ok: false; reason: string } {
    const digest = this.deps.sha256(JSON.stringify(installed.manifest));
    if (digest !== installed.digest) {
      return { ok: false, reason: 'Stored manifest digest mismatch — the pack was modified after install.' };
    }
    const result = validateManifest(installed.manifest, this.validateOptions(installed));
    if (!result.ok) {
      return { ok: false, reason: formatPackIssues(result.issues) };
    }
    return { ok: true, pack: result.pack };
  }

  /** Boot pipeline (ToolAppService pattern): revalidate everything, self-disable on any violation. Sandbox-death reasons persist (a crashed pack re-arms only via re-import). */
  async reconcile(): Promise<number> {
    let disabled = 0;
    const packs = this.settings().packs;
    for (let index = 0; index < packs.length; index += 1) {
      const installed = packs[index];
      const verdict = this.validateInstalled(installed);
      const sandboxReason =
        installed.error?.startsWith(SANDBOX_DISABLE_REASON_PREFIX) && verdict.ok ? installed.error : undefined;
      const error = verdict.ok ? sandboxReason : verdict.reason;
      if (error !== installed.error) {
        packs[index] = { ...installed, error };
        disabled += 1;
      }
      const id = (installed.manifest as { id?: unknown })?.id;
      if (typeof id === 'string') {
        await this.deps.status?.record({
          appId: id,
          kind: 'pack',
          status: error ? 'failing' : 'ok',
          error: error ?? null,
        });
      }
    }
    if (disabled > 0) {
      await this.persist(packs);
    }
    return disabled;
  }

  /**
   * Installs bundled packs (plan 26 S7): validated as bundled manifests,
   * origin `bundled`, only when the id is not already installed — a
   * user import or upgrade is never clobbered. A BUNDLED install whose
   * shipped version is newer upgrades in place (user config and enabled
   * state carry over). Returns ids installed or upgraded.
   */
  async ensureBundled(manifests: unknown[]): Promise<string[]> {
    const installed: string[] = [];
    for (const manifest of manifests) {
      const result = validateManifest(manifest, { bundled: true });
      if (!result.ok) {
        console.error('Bundled mini-app pack failed validation:', result.issues[0]?.path, result.issues[0]?.message);
        continue;
      }
      const next = result.pack.manifest;
      if (this.settings().removedBundled.includes(next.id)) {
        continue;
      }
      const existing = this.locate(next.id);
      if (existing && existing.origin.kind !== 'bundled') {
        continue;
      }
      if (
        existing &&
        !versionGreaterThan(next.version, (existing.manifest as { version: string }).version)
      ) {
        continue;
      }
      await this.importManifest(JSON.stringify(manifest), { kind: 'bundled' });
      installed.push(next.id);
    }
    return installed;
  }

  async importManifest(json: string, origin: InstalledMiniApp['origin']): Promise<ImportMiniAppResult> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      return { ok: false, error: 'The file is not valid JSON.' };
    }
    const record = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    if (origin.kind === 'imported') {
      if (record.kind !== 'mini-app') {
        return {
          ok: false,
          error:
            'An imported manifest must be the family envelope (kind: mini-app). Pack-shaped manifests are bundled-only; imported packs install through the extension sources pipeline.',
        };
      }
      if (record.entry !== undefined) {
        return {
          ok: false,
          error:
            'Imported code packs (Tier 2) install through the extension sources pipeline — consent and digest pinning are required before any pack code lands (ADR-0030 clause 5).',
        };
      }
      const projection = projectImportedEnvelope(record, 'T0');
      if (!projection.ok) {
        return { ok: false, error: projection.reason };
      }
      parsed = projection.manifest;
    }
    const result = validateManifest(parsed, { bundled: origin.kind === 'bundled' });
    if (!result.ok) {
      return { ok: false, error: formatPackIssues(result.issues) };
    }
    return this.installParsed(parsed, origin);
  }

  /**
   * The one internal entry point for the sources pipeline: the pipeline has
   * already projected the envelope and re-derived the digest/consent. This
   * is not a compat lane — external imports go through `importManifest`
   * and never reach this method with a pack-shaped manifest.
   */
  async importProjectedManifest(
    json: string,
    origin: InstalledMiniApp['origin'],
  ): Promise<ImportMiniAppResult> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      return { ok: false, error: 'The file is not valid JSON.' };
    }
    const record = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    const sandboxed = origin.kind === 'imported' && typeof record.entry === 'string' && record.entry.length > 0;
    const result = validateManifest(parsed, {
      bundled: origin.kind === 'bundled',
      ...(sandboxed ? { sandboxed: true } : {}),
    });
    if (!result.ok) {
      return { ok: false, error: formatPackIssues(result.issues) };
    }
    return this.installParsed(parsed, origin);
  }

  private async installParsed(parsed: unknown, origin: InstalledMiniApp['origin']): Promise<ImportMiniAppResult> {
    const incoming = parsed as { id: string; version: string };
    const existing = this.locate(incoming.id);
    if (existing && !versionGreaterThan(incoming.version, (existing.manifest as { version: string }).version)) {
      return {
        ok: false,
        error: `Version ${incoming.version} does not increase the installed ${(existing.manifest as { version: string }).version} — an import over an installed id must raise the version.`,
      };
    }
    const installed: InstalledMiniApp = {
      manifest: parsed,
      origin: origin.kind === 'imported' ? { ...origin, importedAt: this.deps.now() } : origin,
      digest: this.deps.sha256(JSON.stringify(parsed)),
      enabled: existing?.enabled ?? true,
      config: existing?.config,
    };
    const packs = this.settings().packs.filter((pack) => (pack.manifest as { id?: unknown })?.id !== incoming.id);
    packs.push(installed);
    await this.persist(packs);
    await this.deps.status?.record({ appId: incoming.id, kind: 'pack', status: 'ok' });
    return { ok: true, view: this.viewOf(installed) };
  }

  async remove(id: string): Promise<boolean> {
    const packs = this.settings().packs;
    const target = packs.find((pack) => (pack.manifest as { id?: unknown })?.id === id);
    if (!target) {
      return false;
    }
    const removedBundled =
      target.origin.kind === 'bundled' && !this.settings().removedBundled.includes(id)
        ? [...this.settings().removedBundled, id]
        : this.settings().removedBundled;
    await this.deps.updateMiniApps({ packs: packs.filter((pack) => (pack.manifest as { id?: unknown })?.id !== id), removedBundled });
    return true;
  }

  /** Clears bundled tombstones and reinstalls the bundled packs (the restore affordance). */
  async restoreBundled(manifests: unknown[]): Promise<string[]> {
    await this.deps.updateMiniApps({ removedBundled: [] });
    return this.ensureBundled(manifests);
  }

  async setEnabled(id: string | null, enabled: boolean): Promise<MiniAppSetEnabledResult> {
    if (id === null) {
      await this.deps.updateMiniApps({ masterEnabled: enabled });
      return { ok: true };
    }
    const packs = [...this.settings().packs];
    const index = packs.findIndex((pack) => (pack.manifest as { id?: unknown })?.id === id);
    if (index < 0) {
      return { ok: false, error: 'Unknown pack.' };
    }
    const target = packs[index];
    if (enabled && target.error) {
      return { ok: false, error: target.error };
    }
    const grade = this.deps.t2Isolation();
    if (enabled && this.isSandboxed(target) && t2IsolationBlocksImports(grade)) {
      return { ok: false, error: t2IsolationBlockReason(grade) };
    }
    packs[index] = { ...target, enabled };
    await this.persist(packs);
    return { ok: true };
  }

  /** Sandbox death lands here (ADR-0030 clause 1): disable + surface the reason; re-enable stays blocked until re-import. */
  async selfDisable(id: string, reason: string): Promise<void> {
    const packs = [...this.settings().packs];
    const index = packs.findIndex((pack) => (pack.manifest as { id?: unknown })?.id === id);
    if (index < 0) {
      return;
    }
    packs[index] = { ...packs[index], enabled: false, error: `${SANDBOX_DISABLE_REASON_PREFIX}${reason}` };
    await this.persist(packs);
    await this.deps.status?.record({ appId: id, kind: 'pack', status: 'failing', error: reason });
  }

  /**
   * The sandbox spawn target for one pack: runnable, imported content
   * landed by the sources pipeline (a real content dir — never in-repo),
   * with both digests pinned. Null when anything is missing.
   */
  sandboxTarget(id: string): {
    packId: string;
    manifest: Record<string, unknown>;
    contentPath: string;
    manifestDigest: string;
    contentDigest: string | null;
    config: Record<string, unknown>;
  } | null {
    const installed = this.locate(id);
    if (!installed) {
      return null;
    }
    const verdict = this.validateInstalled(installed);
    if (!verdict.ok || !installed.enabled || installed.error || !this.settings().masterEnabled) {
      return null;
    }
    if (!this.isSandboxed(installed) || typeof installed.origin.path !== 'string') {
      return null;
    }
    return {
      packId: id,
      manifest: installed.manifest as Record<string, unknown>,
      contentPath: installed.origin.path,
      manifestDigest: installed.digest,
      contentDigest: null,
      config: installed.config ?? {},
    };
  }

  async saveConfig(id: string, values: unknown): Promise<MiniAppSaveConfigResult> {
    const installed = this.locate(id);
    if (!installed) {
      return { ok: false, error: 'Unknown pack.' };
    }
    const verdict = this.validateInstalled(installed);
    if (!verdict.ok) {
      return { ok: false, error: verdict.reason };
    }
    const result = validatePackConfig(verdict.pack, values);
    if (!result.ok) {
      return { ok: false, error: formatPackIssues(result.issues) };
    }
    const packs = this.settings().packs.map((pack) =>
      (pack.manifest as { id?: unknown })?.id === id ? { ...pack, config: result.values } : pack
    );
    await this.persist(packs);
    return { ok: true, values: result.values };
  }

  private viewOf(installed: InstalledMiniApp): MiniAppView {
    const manifest = installed.manifest as {
      id: string;
      version: string;
      kind: PackKind;
      capabilities: string[];
      icon?: string;
      author?: string;
      license?: string;
      repository?: string;
      categories?: string[];
      docs?: unknown;
      i18n?: { defaultLocale: string; locales: Record<string, Record<string, string>> };
    };
    const validated = validateManifest(installed.manifest, this.validateOptions(installed));
    const contributions = (installed.manifest as { contributions?: { commands?: { id: string }[] } }).contributions;
    const locale = getLocale();
    return {
      id: manifest.id,
      version: manifest.version,
      kind: manifest.kind,
      title: label(manifest, 'title', locale) ?? manifest.id,
      ...(label(manifest, 'description', locale) ? { description: label(manifest, 'description', locale) } : {}),
      ...(manifest.icon ? { icon: manifest.icon } : {}),
      ...(manifest.author ? { author: manifest.author } : {}),
      ...(manifest.license ? { license: manifest.license } : {}),
      ...(manifest.repository ? { repository: manifest.repository } : {}),
      ...(Array.isArray(manifest.categories) && manifest.categories.length > 0 ? { categories: [...manifest.categories] } : {}),
      capabilities: manifest.capabilities ?? [],
      enabled: installed.enabled,
      ...(installed.error ? { error: installed.error } : {}),
      originKind: installed.origin.kind,
      ...(this.isSandboxed(installed) ? { sandboxed: true } : {}),
      ...(manifest.docs !== undefined ? { docs: true } : {}),
      ...(installed.origin.kind === 'imported' && installed.origin.importedAt
        ? { importedAt: installed.origin.importedAt }
        : {}),
      commands: Array.isArray(contributions?.commands) ? contributions.commands.map((command) => command.id) : [],
      configFields: validated.ok ? configFieldViews(validated.pack, locale) : [],
      configValues: installed.config ?? {},
      ...(validated.ok && ruleBindingViews(validated.pack, locale).length > 0 ? { ruleBindings: ruleBindingViews(validated.pack, locale) } : {}),
      ...(validated.ok && launchOptionViews(validated.pack, locale).length > 0 ? { launchOptions: launchOptionViews(validated.pack, locale) } : {}),
      ...(validated.ok && validated.pack.manifest.kind === 'assessment' ? { classifyRules: validated.pack.manifest.run.classify } : {}),
    };
  }

  getState(): MiniAppsState {
    const settings = this.settings();
    return {
      masterEnabled: settings.masterEnabled,
      packs: settings.packs.map((installed) => this.viewOf(installed)),
      removedBundled: settings.removedBundled,
    };
  }

  /** The validated pack a later stage (S2+/S3) may execute; null unless runnable. */
  runnablePack(id: string): ValidatedPack | null {
    const installed = this.locate(id);
    if (!installed || !installed.enabled || installed.error || !this.settings().masterEnabled) {
      return null;
    }
    const verdict = this.validateInstalled(installed);
    return verdict.ok ? verdict.pack : null;
  }

  /** Rule-binding introspection for the rules editor + impact preview (plan 51 S2.2/S2.6). */
  bindingsFor(id: string): MiniAppRuleBindingView[] {
    const installed = this.locate(id);
    if (!installed) {
      return [];
    }
    const verdict = this.validateInstalled(installed);
    return verdict.ok ? ruleBindingViews(verdict.pack) : [];
  }
}

function versionGreaterThan(candidate: string, installed: string): boolean {
  const parse = (version: string) => version.split('-')[0].split('.').map((part) => Number.parseInt(part, 10));
  const [aMajor, aMinor, aPatch] = parse(candidate);
  const [bMajor, bMinor, bPatch] = parse(installed);
  if (aMajor !== bMajor) return aMajor > bMajor;
  if (aMinor !== bMinor) return aMinor > bMinor;
  return aPatch > bPatch;
}
