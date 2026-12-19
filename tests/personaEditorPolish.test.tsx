// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import Ajv2020 from 'ajv/dist/2020';
import { PersonaEditor } from '@renderer/settings-react/personas/PersonaEditor';
import { buildPersonaPackPreview } from '@renderer/settings-react/personas/persona-pack';
import { PersonasTab } from '@renderer/settings-react/tabs/PersonasTab';
import { TEXT, interpolate } from '@shared/constants/text';
import { personaMediaUrl } from '@shared/personas';
import { personaContractMediaPath } from '@renderer/shared/personaMedia';
import {
  APP_VIEWS,
  GENERAL,
  MINE,
  TOOL_CATALOG,
  TOOL_ROWS,
  detailFor,
  installSettingsApi,
  makeDetailMap,
} from './helpers/persona-settings-harness';

beforeAll(() => {
  if (!('ResizeObserver' in window)) {
    Object.defineProperty(window, 'ResizeObserver', {
      writable: true,
      value: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    });
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

const AVATAR_ID = 'd'.repeat(64);
const TAG_ID = 'e'.repeat(64);

async function openEditor(name = 'My analyst'): Promise<void> {
  render(<PersonasTab enabled />);
  await screen.findByRole('link', { name: 'Edit General assistant' });
  fireEvent.click(screen.getByRole('link', { name: `Edit ${name}` }));
  await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
}

async function openNew(): Promise<void> {
  render(<PersonasTab enabled />);
  await screen.findByRole('link', { name: 'Edit General assistant' });
  fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_CREATE }));
  await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
}

function saveButton(): HTMLButtonElement {
  return screen.getAllByRole('button', {
    name: new RegExp(`^(${TEXT.PERSONA_EDITOR_SAVE}|${TEXT.PERSONA_EDITOR_SAVE_CREATE})$`),
  })[0] as HTMLButtonElement;
}

function sectionButton(label: RegExp | string): HTMLButtonElement {
  return screen.getByRole('button', { name: label }) as HTMLButtonElement;
}

function exactSection(value: string): RegExp {
  return new RegExp(`^${value}`);
}

describe('persona editor identity, context and prompt', () => {
  it('shows a read-only key/ID subtitle, description counter and source/custom indicator', async () => {
    installSettingsApi();
    await openEditor('My analyst');

    const key = document.querySelector('[data-persona-key]');
    expect(key?.textContent).toContain(MINE.key);
    expect(document.querySelector('[data-persona-id]')?.textContent).toContain(MINE.id);
    expect(document.querySelector('input[data-persona-key]')).toBeNull();
    expect(document.querySelector('[data-persona-description-count]')?.textContent).toBe(
      interpolate(TEXT.PERSONA_CHAR_COUNT, { count: 'Short answers'.length, max: 120 })
    );
    const badge = document.querySelector('[data-persona-description-meta]');
    expect(badge?.textContent).toContain(TEXT.PERSONA_DESCRIPTION_CUSTOM_BADGE);
    expect(badge?.textContent).not.toContain(TEXT.PERSONA_DESCRIPTION_SOURCE_BADGE);
    fireEvent.change(document.querySelector('#persona-description') as HTMLInputElement, {
      target: { value: 'Edited custom description' },
    });
    expect(
      document.querySelector('[data-persona-description-meta]')?.textContent
    ).toContain(TEXT.PERSONA_DESCRIPTION_CUSTOM_BADGE);
  });

  it('shows the Source indicator only for built-in personas', async () => {
    installSettingsApi();
    await openEditor('General assistant');
    const badge = document.querySelector('[data-persona-description-meta]');
    expect(badge?.textContent).toContain(TEXT.PERSONA_DESCRIPTION_SOURCE_BADGE);
    expect(badge?.textContent).not.toContain(TEXT.PERSONA_DESCRIPTION_CUSTOM_BADGE);
  });

  it('shows a Custom indicator and key preview for a new persona', async () => {
    installSettingsApi();
    await openNew();
    fireEvent.change(document.querySelector('#persona-name') as HTMLInputElement, {
      target: { value: 'Interview coach' },
    });
    expect(document.querySelector('[data-persona-identity-subtitle]')?.textContent).toContain(
      'user-interview-coach-xxxxxxxx'
    );
    expect(screen.getAllByText(TEXT.PERSONA_DESCRIPTION_CUSTOM_BADGE).length).toBeGreaterThan(0);
  });

  it('shows read-only model/runtime context with a link to AI settings', async () => {
    const harness = installSettingsApi();
    await openEditor('My analyst');
    const context = document.querySelector('[data-persona-context]') as HTMLElement;
    expect(within(context).getByText(TEXT.PERSONA_CONTEXT_TITLE)).toBeTruthy();
    expect(within(context).getByText(TEXT.PERSONA_CONTEXT_DESCRIPTION)).toBeTruthy();
    expect(document.querySelector('[data-persona-context] input, [data-persona-context] select')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_CONTEXT_ACTION }));
    expect(harness.api.onSettingsOpen).toHaveBeenCalledWith({ tab: 'api', section: 'tasks' });
  });

  it('renders version history with multiple versions and diffs an older version against the current one', async () => {
    const details = makeDetailMap();
    details[MINE.id] = {
      ...details[MINE.id],
      currentVersionId: `${MINE.id}-v2`,
      versions: [
        {
          id: `${MINE.id}-v1`,
          version: 1,
          promptTemplate: 'Answer briefly.',
          variablesSchema: {},
          defaultLocale: 'en',
          templateEngine: 'restricted',
          responseLanguage: 'auto',
          languageNotes: '',
          contentHash: 'hash-v1',
          publishedAt: '2026-12-10T10:00:00.000Z',
          createdAt: '2026-12-10T10:00:00.000Z',
        },
        {
          id: `${MINE.id}-v2`,
          version: 2,
          promptTemplate: 'Answer briefly and cite what you used.',
          variablesSchema: {},
          defaultLocale: 'en',
          templateEngine: 'restricted',
          responseLanguage: 'auto',
          languageNotes: '',
          contentHash: 'hash-v2',
          publishedAt: '2026-12-11T10:00:00.000Z',
          createdAt: '2026-12-11T10:00:00.000Z',
        },
      ],
    };
    installSettingsApi({ details });
    await openEditor('My analyst');

    const history = document.querySelector('[data-as="persona-version-history"]') as HTMLElement;
    expect(history).toBeTruthy();
    expect(within(history).getByText(TEXT.PERSONA_HISTORY_TITLE)).toBeTruthy();
    const rows = history.querySelectorAll('[data-as="persona-version-row"]');
    expect(rows).toHaveLength(2);
    expect(rows[1].textContent).toContain(TEXT.PERSONA_HISTORY_CURRENT);

    const compare = within(history).getByRole('button', { name: 'Compare version 1' });
    fireEvent.click(compare);
    expect(await screen.findByText(TEXT.PERSONA_DIFF_ORIGINAL)).toBeTruthy();
    expect(screen.getAllByText(TEXT.PERSONA_DIFF_CURRENT).length).toBeGreaterThanOrEqual(1);
    const diff = document.querySelector('[data-as="persona-version-diff"]') as HTMLElement;
    expect(diff.textContent).toContain('Change 1 of 1');
    fireEvent.click(compare);
    expect(screen.queryByText(TEXT.PERSONA_DIFF_ORIGINAL)).toBeNull();
  });

  it('compares the unsaved prompt draft with the current version', async () => {
    installSettingsApi();
    await openEditor('My analyst');
    const prompt = screen.getByLabelText(TEXT.PERSONA_FIELD_INSTRUCTIONS) as HTMLTextAreaElement;
    fireEvent.change(prompt, { target: { value: 'Updated draft instructions.' } });

    const compare = screen.getByRole('button', { name: TEXT.PERSONA_PROMPT_COMPARE });
    expect(compare.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(compare);
    expect(await screen.findByText(TEXT.PERSONA_PROMPT_DIFF_LABEL)).toBeTruthy();
    expect(screen.getByText(TEXT.PERSONA_PROMPT_DIFF_ORIGINAL)).toBeTruthy();
    expect(screen.getByText(TEXT.PERSONA_PROMPT_DIFF_SUGGESTED)).toBeTruthy();
    expect(screen.getAllByText(TEXT.PERSONA_EDITOR_DIRTY).length).toBeGreaterThan(0);
  });
});

describe('persona editor summary rows and preview JSON', () => {
  it('collapses summary rows with current-value summaries and toggles with click/keyboard', async () => {
    installSettingsApi();
    await openEditor('My analyst');

    for (const label of [
      TEXT.PERSONA_SECTION_LANGUAGES,
      TEXT.PERSONA_SECTION_TOOLS,
      TEXT.PERSONA_SECTION_TOOL_RULES,
      TEXT.PERSONA_SECTION_SKILLS,
      TEXT.PERSONA_SECTION_GENERATION,
    ]) {
      expect(sectionButton(exactSection(label)).getAttribute('aria-expanded')).toBe('false');
    }
    const tools = sectionButton(exactSection(TEXT.PERSONA_SECTION_TOOLS));
    fireEvent.click(tools);
    expect(tools.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(tools, { key: 'Enter' });
    expect(tools.getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(tools, { key: ' ' });
    expect(tools.getAttribute('aria-expanded')).toBe('true');
  });

  it('formats long summaries with +N overflow', async () => {
    const details = makeDetailMap();
    details[MINE.id] = {
      ...details[MINE.id],
      skillDefaults: [
        { skillKey: 'app-notes', activation: 'always', priority: 0 },
        { skillKey: 'app-mail', activation: 'always', priority: 0 },
        { skillKey: 'app-single', activation: 'always', priority: 0 },
      ],
    };
    installSettingsApi({ details });
    await openEditor('My analyst');
    const skills = sectionButton(exactSection(TEXT.PERSONA_SECTION_SKILLS));
    expect(skills.textContent).toContain(interpolate(TEXT.PERSONA_SECTION_SKILLS_ENABLED, { count: 3 }));
    expect(skills.textContent).toContain(interpolate(TEXT.PERSONA_SECTION_MORE, { count: 1 }));
  });

  it('supports deep-linking a section through the section query parameter', async () => {
    installSettingsApi();
    window.history.replaceState(null, '', `/?section=tools#/settings/personas/${MINE.id}`);
    render(<PersonasTab enabled route={{ kind: 'edit', id: MINE.id }} />);
    await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
    expect(sectionButton(exactSection(TEXT.PERSONA_SECTION_TOOLS)).getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(screen.getByRole('heading', { name: exactSection(TEXT.PERSONA_SECTION_TOOLS) })).toBeTruthy();
  });

  it('shows a contract-valid Preview JSON payload without internal fields and copies it with feedback', async () => {
    const details = makeDetailMap();
    details[MINE.id] = {
      ...details[MINE.id],
      avatar: { assetId: AVATAR_ID, url: personaContractMediaPath(AVATAR_ID) },
      tags: [
        {
          label: 'Work',
          icon: '💼',
          assetId: TAG_ID,
          url: personaContractMediaPath(TAG_ID),
        },
      ],
      locales: [
        {
          id: 'locale-el',
          locale: 'el',
          revision: 1,
          name: 'Αναλυτής',
          description: 'Σύντομες απαντήσεις',
          languageNotes: 'Να απαντά στα ελληνικά.',
          status: 'published',
          source: 'authored',
          sourceHash: 'a'.repeat(64),
          reviewedBy: null,
          reviewedAt: null,
          needsReview: false,
          contentHash: 'b'.repeat(64),
        },
      ],
    };
    installSettingsApi({ details });
    await openEditor('My analyst');

    const toggle = screen.getByRole('button', { name: new RegExp(TEXT.PERSONA_SECTION_PREVIEW_JSON) });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    const jsonText = document.querySelector('[data-persona-json]')?.textContent ?? '';
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const schema = JSON.parse(
      readFileSync(path.resolve(__dirname, '../contracts/personas/persona.schema.json'), 'utf8')
    );
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    const validate = ajv.compile(schema);
    expect(validate(parsed), JSON.stringify(validate.errors)).toBe(true);
    const persona = parsed.persona as Record<string, unknown>;
    expect(persona.avatar).toEqual({
      asset_id: AVATAR_ID,
      url: personaContractMediaPath(AVATAR_ID),
    });
    expect((persona.tags as Record<string, unknown>[])[0]).toMatchObject({
      label: 'Work',
      icon: '💼',
      asset_id: TAG_ID,
      url: personaContractMediaPath(TAG_ID),
    });
    expect(jsonText).not.toContain('mediaUrl');
    expect(jsonText).not.toContain('thumbUrl');
    expect(jsonText).not.toContain('isDefault');
    expect(jsonText).not.toContain('persona-media://');
    expect(jsonText).not.toContain('"id"');

    const saveFile = vi.fn(async () => '/tmp/persona.json');
    (window.electronAPI as unknown as { saveFile: typeof saveFile }).saveFile = saveFile;
    fireEvent.click(screen.getByRole('button', { name: new RegExp(TEXT.PERSONA_JSON_EXPORT) }));
    await waitFor(() => expect(saveFile).toHaveBeenCalled());
    const exported = JSON.parse(
      (saveFile.mock.calls[0] as unknown as [{ content: string }])[0].content
    ) as { persona: { avatar: Record<string, unknown>; tags: Array<Record<string, unknown>> } };
    expect(exported.persona.avatar).toEqual({ data_url: 'data:image/png;base64,AVATAR' });
    expect(exported.persona.tags[0]).toMatchObject({
      label: 'Work',
      icon: '💼',
      image_url: 'data:image/png;base64,TAG',
    });
    expect(await screen.findByText(TEXT.PERSONA_JSON_EXPORTED)).toBeTruthy();

    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    fireEvent.click(screen.getByRole('button', { name: new RegExp(TEXT.PERSONA_JSON_COPY) }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(jsonText));
    expect(await screen.findByText(TEXT.PERSONA_JSON_COPIED)).toBeTruthy();

    writeText.mockRejectedValueOnce(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(TEXT.PERSONA_JSON_COPY) }));
    expect(await screen.findByText(TEXT.PERSONA_JSON_COPY_FAILED)).toBeTruthy();
  });

  it('builds a valid draft payload through the shared contract mapper', () => {
    const detail = detailFor(MINE, {
      avatar: { assetId: AVATAR_ID, url: personaContractMediaPath(AVATAR_ID) },
      tags: [{ label: 'Work', assetId: TAG_ID, url: personaContractMediaPath(TAG_ID) }],
    });
    const draft = {
      name: 'Draft persona',
      description: 'Draft description',
      icon: 'sparkles',
      accent: 'neutral',
      avatar: detail.avatar,
      tags: detail.tags,
      promptTemplate: 'Be concise.',
      responseLanguage: 'auto',
      languageNotes: '',
      defaultLocale: 'en',
      locales: [],
      toolRules: [],
      skillDefaults: [],
    };
    const pack = buildPersonaPackPreview({ detail, draft }) as {
      persona: { key: string; avatar: unknown; tags: Array<Record<string, unknown>> };
      version: Record<string, unknown>;
    };
    expect(pack.persona.key).toBe(MINE.key);
    expect(pack.persona.avatar).toEqual({
      asset_id: AVATAR_ID,
      url: personaContractMediaPath(AVATAR_ID),
    });
    expect(pack.persona.tags[0]).toMatchObject({ asset_id: TAG_ID });
    expect(pack.version.content_hash).toMatch(/^[0-9a-f]{64}$/);
    const schema = JSON.parse(
      readFileSync(path.resolve(__dirname, '../contracts/personas/persona.schema.json'), 'utf8')
    );
    const validate = new Ajv2020({ strict: false, allErrors: true }).compile(schema);
    expect(validate(pack), JSON.stringify(validate.errors)).toBe(true);
  });
});

describe('persona editor sticky footer and save states', () => {
  it('uses Save & Create on create, Save changes on edit, and disables with an explanation while invalid', async () => {
    installSettingsApi();
    await openNew();
    expect(screen.getByRole('button', { name: TEXT.PERSONA_EDITOR_SAVE_CREATE })).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    expect(screen.getByText(TEXT.PERSONA_FIELD_NAME_REQUIRED)).toBeTruthy();

    cleanup();
    window.history.replaceState(null, '', '/');
    await openEditor('My analyst');
    expect(screen.getByRole('button', { name: TEXT.PERSONA_EDITOR_SAVE })).toBeTruthy();
    expect(document.querySelector('[data-persona-footer]')?.className).toContain('sticky');
    expect(document.querySelector('[data-persona-footer]')?.className).toContain('bottom-0');
    expect(document.querySelector('.mr-1')).toBeNull();
  });

  it('uses RTL-safe chevron rotation on summary rows', async () => {
    installSettingsApi();
    await openEditor('My analyst');
    const tools = sectionButton(exactSection(TEXT.PERSONA_SECTION_TOOLS));
    const chevron = tools.querySelector('svg');
    expect(chevron?.getAttribute('class')).toContain('rtl:rotate-180');
    fireEvent.click(tools);
    expect(chevron?.getAttribute('class')).toContain('rotate-90');
  });

  it('tracks submitting and saved states, and keeps retry on save errors', async () => {
    const harness = installSettingsApi();
    const onSaved = vi.fn();
    render(
      <PersonaEditor
        personaId={MINE.id}
        personas={[MINE, GENERAL]}
        toolCatalog={TOOL_CATALOG}
        toolRows={TOOL_ROWS}
        apps={APP_VIEWS}
        onBack={vi.fn()}
        onSaved={onSaved}
        onOpenPersona={vi.fn()}
        onDeleted={vi.fn()}
        onRefresh={vi.fn()}
      />
    );
    await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
    fireEvent.change(document.querySelector('#persona-name') as HTMLInputElement, {
      target: { value: 'Updated name' },
    });
    const updateMock = harness.api.updatePersona as ReturnType<typeof vi.fn>;
    updateMock.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(saveButton());
    expect(await screen.findByText(TEXT.PERSONA_EDITOR_RETRY_SAVE)).toBeTruthy();
    expect((document.querySelector('#persona-name') as HTMLInputElement).value).toBe('Updated name');

    let resolveUpdate: ((value: unknown) => void) | null = null;
    updateMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUpdate = resolve;
        })
    );
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_EDITOR_RETRY_SAVE }));
    expect(saveButton().disabled).toBe(true);
    expect((await screen.findAllByText(TEXT.PERSONA_EDITOR_SAVING)).length).toBeGreaterThan(0);
    resolveUpdate?.({
      ok: true,
      persona: { ...harness.details[MINE.id], name: 'Updated name' },
    });
    await waitFor(() =>
      expect(screen.getAllByText(TEXT.PERSONA_EDITOR_SAVED).length).toBeGreaterThan(0)
    );
    expect(onSaved).toHaveBeenCalled();
  });

  it('resets dirty changes only after confirmation', async () => {
    installSettingsApi();
    await openEditor('My analyst');
    const description = document.querySelector('#persona-description') as HTMLInputElement;
    fireEvent.change(description, { target: { value: 'Unsaved reset edit' } });
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_EDITOR_RESET }));
    expect(await screen.findByText(TEXT.PERSONA_EDITOR_RESET_TITLE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_DISCARD_CANCEL }));
    await waitFor(() => expect(screen.queryByText(TEXT.PERSONA_EDITOR_RESET_TITLE)).toBeNull());
    expect(description.value).toBe('Unsaved reset edit');

    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_EDITOR_RESET }));
    fireEvent.click(await screen.findByRole('button', { name: TEXT.PERSONA_EDITOR_RESET_CONFIRM }));
    await waitFor(() => expect(description.value).toBe('Short answers'));
  });

  it('saves asset refs on update without protocol URLs or base64 blobs', async () => {
    const details = makeDetailMap();
    details[MINE.id] = {
      ...details[MINE.id],
      avatar: {
        assetId: AVATAR_ID,
        url: personaContractMediaPath(AVATAR_ID),
        thumbUrl: personaMediaUrl(AVATAR_ID, true),
      },
      tags: [
        {
          label: 'Work',
          assetId: TAG_ID,
          url: personaContractMediaPath(TAG_ID),
          thumbUrl: personaMediaUrl(TAG_ID, true),
        },
      ],
    };
    const harness = installSettingsApi({ details });
    await openEditor('My analyst');
    fireEvent.click(saveButton());
    await waitFor(() => expect(harness.api.updatePersona).toHaveBeenCalled());
    const payload = (harness.api.updatePersona as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(payload.avatar).toEqual({
      assetId: AVATAR_ID,
      url: personaContractMediaPath(AVATAR_ID),
    });
    expect(payload.tags).toEqual([
      { label: 'Work', assetId: TAG_ID, url: personaContractMediaPath(TAG_ID) },
    ]);
    expect(JSON.stringify(payload)).not.toContain('persona-media://');
    expect(JSON.stringify(payload)).not.toContain('thumbUrl');
  });

  it('has no axe violations with sections expanded and Preview JSON open', async () => {
    installSettingsApi();
    render(
      <main aria-label="Settings">
        <PersonasTab enabled />
      </main>
    );
    await screen.findByRole('link', { name: 'Edit General assistant' });
    fireEvent.click(screen.getByRole('link', { name: 'Edit My analyst' }));
    await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
    for (const label of [
      TEXT.PERSONA_SECTION_LANGUAGES,
      TEXT.PERSONA_SECTION_TOOLS,
      TEXT.PERSONA_SECTION_TOOL_RULES,
      TEXT.PERSONA_SECTION_SKILLS,
      TEXT.PERSONA_SECTION_GENERATION,
    ]) {
      fireEvent.click(sectionButton(exactSection(label)));
    }
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(TEXT.PERSONA_SECTION_PREVIEW_JSON) })
    );
    const results = await axe.run(document.body);
    const summary = results.violations
      .map(
        (violation) =>
          `${violation.id} (${violation.impact}): ${violation.nodes
            .map((node) => node.target.join(' '))
            .join(' | ')}`
      )
      .join('\n');
    expect(summary).toBe('');
  });

  it('keeps the new editor keys across all six locale dictionaries', () => {
    const dir = path.resolve(__dirname, '../src/shared/i18n/dictionaries');
    const en = JSON.parse(readFileSync(path.join(dir, 'en.json'), 'utf8')) as Record<string, string>;
    const keys = Object.keys(en).filter((key) => key.startsWith('PERSONA_'));
    for (const locale of ['el', 'es', 'de', 'fr', 'zh-Hans']) {
      const dict = JSON.parse(readFileSync(path.join(dir, `${locale}.json`), 'utf8')) as Record<
        string,
        string
      >;
      for (const key of keys) {
        expect(dict[key], `${locale}.${key}`).toBeTruthy();
      }
    }
    for (const key of [
      'PERSONA_SECTION_PREVIEW_JSON',
      'PERSONA_PROMPT_COMPARE',
      'PERSONA_EDITOR_SAVE_CREATE',
      'PERSONA_EDITOR_RESET',
      'PERSONA_UPLOAD_UPLOADING',
    ]) {
      expect(en[key]).toBeTruthy();
    }
  });
});
