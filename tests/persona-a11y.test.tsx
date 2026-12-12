// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import axe from 'axe-core';
import { PersonaHeaderIdentity } from '@renderer/chat-react/PersonaHeaderIdentity';
import { PersonaPickerDialog } from '@renderer/chat-react/PersonaSwitcher';
import { Inspector } from '@renderer/chat-react/Inspector';
import { TEXT } from '@shared/constants/text';
import { GENERAL, RESEARCH, IMPORTED } from './helpers/persona-harness';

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

afterEach(() => cleanup());

async function expectNoViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container);
  const summary = results.violations
    .map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`)
    .join('\n');
  expect(summary).toBe('');
}

function inspectorProps(overrides: Partial<Parameters<typeof Inspector>[0]> = {}) {
  return {
    live: null,
    liveTrace: { phase: null, startedAt: null, steps: [] },
    lastAssistant: null,
    lastUserAttachments: [],
    activeModel: null,
    modelProviders: [],
    onModelChange: vi.fn(),
    onExport: vi.fn(),
    ...overrides,
  };
}

describe('persona accessibility', () => {
  it('has no axe violations with the header switcher open', async () => {
    render(
      <PersonaHeaderIdentity
        personas={[GENERAL, RESEARCH]}
        currentId={GENERAL.id}
        onSelect={vi.fn()}
        onSetDefault={vi.fn()}
        onManage={vi.fn()}
        onCreate={vi.fn()}
        size="sm"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Persona: General assistant/ }));
    await screen.findByRole('dialog');
    await expectNoViolations(document.body);
  });

  it('has no axe violations in the controlled picker and its empty/error states', async () => {
    const { rerender } = render(
      <PersonaPickerDialog
        open={true}
        onOpenChange={vi.fn()}
        personas={[GENERAL, RESEARCH]}
        currentId={GENERAL.id}
        onSelect={vi.fn()}
      />
    );
    await expectNoViolations(document.body);

    rerender(
      <PersonaPickerDialog
        open={true}
        onOpenChange={vi.fn()}
        personas={[]}
        currentId={null}
        loading={true}
        error={TEXT.PERSONA_LOAD_FAILED}
        onRetry={vi.fn()}
        onSelect={vi.fn()}
      />
    );
    await screen.findByRole('dialog');
    expect(screen.getByText(TEXT.PERSONA_LOAD_FAILED)).toBeTruthy();
    expect(screen.getByRole('button', { name: TEXT.PERSONA_RETRY })).toBeTruthy();
    await expectNoViolations(document.body);
  });

  it('has no axe violations in the Inspector persona section with the imported link', async () => {
    render(
      <main aria-label="Inspector">
        <Inspector
          {...inspectorProps({
            personaEnabled: true,
            personaCurrent: IMPORTED,
            personaPromptText: 'Old custom instructions',
            personaPromptImported: true,
            onOpenPersonaPicker: vi.fn(),
            onEditPersona: vi.fn(),
          })}
        />
      </main>
    );
    expect(screen.getByRole('button', { name: TEXT.PERSONA_IMPORTED_BADGE })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.PERSONA_IMPORTED_SHOW }));
    expect(screen.getByText('Old custom instructions')).toBeTruthy();
    await expectNoViolations(document.body);
  });

  it('keeps the flag-off editor usable and labelled', () => {
    render(
      <Inspector
        {...inspectorProps({
          personaEnabled: false,
          persona: 'Old text',
          onPersonaChange: vi.fn(),
        })}
      />
    );
    expect(screen.getByPlaceholderText(TEXT.INSPECTOR_PERSONA_PLACEHOLDER)).toBeTruthy();
  });

  it('announces the pending strip through one status region', async () => {
    render(
      <PersonaPickerDialog
        open={false}
        onOpenChange={vi.fn()}
        personas={[GENERAL]}
        currentId={GENERAL.id}
        onSelect={vi.fn()}
      />
    );
    const header = render(
      <PersonaHeaderIdentity
        personas={[GENERAL, RESEARCH]}
        currentId={GENERAL.id}
        pendingId={RESEARCH.id}
        onSelect={vi.fn()}
        size="sm"
      />
    );
    expect(header.container.querySelectorAll('[role="status"]').length).toBe(0);
    expect(screen.getByRole('button', { name: /Pending: Research/ })).toBeTruthy();
  });
});
