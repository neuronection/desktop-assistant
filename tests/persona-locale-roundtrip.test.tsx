// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PrismaClient } from 'generated/prisma/client';
import { bootDatabase, openDatabase } from '@main/db';
import { seedBuiltIns } from '@main/ai/personas/seed';
import { PersonaService } from '@main/services/PersonaService';
import { PersonasTab } from '@renderer/settings-react/tabs/PersonasTab';
import { TEXT } from '@shared/constants/text';
import { installSettingsApi } from './helpers/persona-settings-harness';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', getAppPath: () => process.cwd() },
}));

const SCHEMA_SQL = await readFile(
  path.resolve(__dirname, '../src/main/resources/schema.sql'),
  'utf8'
);

let dir: string | null = null;
let client: PrismaClient | null = null;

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
});

afterEach(async () => {
  cleanup();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  if (client) {
    await client.$disconnect();
    client = null;
  }
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

async function openFresh(): Promise<PersonaService> {
  dir = await mkdtemp(path.join(tmpdir(), 'persona-locale-roundtrip-'));
  const dbPath = path.join(dir, 'conversations.db');
  client = await openDatabase(dbPath);
  await bootDatabase(client, SCHEMA_SQL, dbPath);
  await seedBuiltIns(client);
  return new PersonaService(() => client!);
}

async function openMachineEditor(service: PersonaService) {
  const created = await service.create({
    name: 'Machine source',
    description: 'Source description',
    languageNotes: 'Source notes',
    promptTemplate: 'Prompt.',
    locales: [{ locale: 'el', name: 'Μετάφραση', source: 'machine' }],
  });
  expect(created.ok).toBe(true);
  if (!created.ok) {
    throw new Error('create failed');
  }
  const greek = created.persona.locales.find((row) => row.locale === 'el')!;
  const reviewed = await service.reviewLocale(created.persona.id, {
    locale: 'el',
    contentHash: greek.contentHash,
  });
  expect(reviewed.ok).toBe(true);
  if (!reviewed.ok) {
    throw new Error('review failed');
  }
  const before = reviewed.persona.locales.find((row) => row.locale === 'el')!;
  const personaId = created.persona.id;
  const listed = await service.list();
  const detail = await service.get(personaId);
  expect(detail.ok).toBe(true);
  if (!detail.ok) {
    throw new Error('get failed');
  }
  const harness = installSettingsApi({
    personas: listed,
    details: { [personaId]: detail.persona },
  });
  render(<PersonasTab enabled route={{ kind: 'edit', id: personaId }} />);
  await waitFor(() => expect(document.querySelector('#persona-name')).not.toBeNull());
  return {
    personaId,
    before,
    harness,
    localeEditor: () => document.querySelector('[data-as="persona-locales-editor"]') as HTMLElement,
    localeField: (label: string) =>
      within(
        document.querySelector('[data-as="persona-locales-editor"]') as HTMLElement
      ).getByLabelText(label) as HTMLInputElement,
  };
}

function save(): void {
  fireEvent.click(
    screen.getAllByRole('button', {
      name: new RegExp(`^(${TEXT.PERSONA_EDITOR_SAVE}|${TEXT.PERSONA_EDITOR_SAVE_CREATE})$`),
    })[0]
  );
}

describe('persona editor payload → PersonaService round trip', () => {
  it('preserves machine source and reviewed fields through an unrelated editor save', async () => {
    const service = await openFresh();
    const { personaId, before, harness } = await openMachineEditor(service);

    fireEvent.change(screen.getByLabelText(TEXT.PERSONA_FIELD_INSTRUCTIONS), {
      target: { value: 'Prompt v2.' },
    });
    save();
    await waitFor(() => expect(harness.api.updatePersona).toHaveBeenCalled());
    const payload = (harness.api.updatePersona as ReturnType<typeof vi.fn>).mock.calls[0][1];

    const updated = await service.update(personaId, payload);
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.persona.locales.find((row) => row.locale === 'el')).toMatchObject({
        source: 'machine',
        sourceHash: before.sourceHash,
        reviewedBy: 'local',
        reviewedAt: before.reviewedAt,
        needsReview: false,
      });
    }
  });

  it('clears review when the editor changes a machine locale row', async () => {
    const service = await openFresh();
    const { personaId, harness, localeField } = await openMachineEditor(service);

    fireEvent.change(localeField(TEXT.PERSONA_FIELD_NAME), {
      target: { value: 'Νέα μετάφραση' },
    });
    save();
    expect(await screen.findByText(TEXT.PERSONA_MACHINE_REVIEW_TITLE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_MACHINE_REVIEW_CONFIRM }));
    await waitFor(() => expect(harness.api.updatePersona).toHaveBeenCalled());
    const payload = (harness.api.updatePersona as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(payload.locales[0]).toMatchObject({ source: 'machine' });

    const updated = await service.update(personaId, payload);
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.persona.locales.find((row) => row.locale === 'el')).toMatchObject({
        source: 'machine',
        reviewedBy: null,
        reviewedAt: null,
        needsReview: true,
      });
    }
  });
});
