// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Inspector, type InspectorProps } from '@renderer/chat-react/Inspector';
import { DesktopContextBar } from '@renderer/chat-react/desktop/DesktopContextBar';
import { modelSelectionKey } from '@shared/ai/tasks';
import { TEXT } from '@shared/constants/text';

afterEach(cleanup);

it('shows one selected provider and emits the other provider when choosing an identical model ID from the context bar', () => {
  const ollama = modelSelectionKey('ollama', 'qwen3:8b');
  const openjarvis = modelSelectionKey('openjarvis', 'qwen3:8b');
  const onModelChange = vi.fn();
  const providers = [
    { id: 'ollama', name: 'Ollama Local', models: [{ id: ollama, name: 'qwen3:8b' }] },
    { id: 'openjarvis', name: 'OpenJarvis Local', models: [{ id: openjarvis, name: 'qwen3:8b' }] },
  ];
  const base = {
    modelProviders: providers,
    hasProvider: true,
    staleModel: false,
    onModelChange,
    onOpenSetup: vi.fn(),
    onSpeakChange: vi.fn(),
  };
  const { rerender } = render(<DesktopContextBar {...base} activeModel={ollama} />);

  fireEvent.click(screen.getByLabelText(TEXT.INSPECTOR_MODEL_LABEL));
  let options = screen.getAllByRole('option', { name: 'qwen3:8b' });
  expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['true', 'false']);
  fireEvent.click(options[1]);
  expect(onModelChange).toHaveBeenLastCalledWith(openjarvis);

  rerender(<DesktopContextBar {...base} activeModel={openjarvis} />);
  fireEvent.click(screen.getByLabelText(TEXT.INSPECTOR_MODEL_LABEL));
  options = screen.getAllByRole('option', { name: 'qwen3:8b' });
  expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['false', 'true']);
  fireEvent.click(screen.getByRole('option', { name: TEXT.INSPECTOR_CLEAR_MODEL_LABEL }));
  expect(onModelChange).toHaveBeenLastCalledWith(null);
});

it('searches models by provider name in the shared desktop/expanded combobox', () => {
  const ollama = modelSelectionKey('ollama', 'qwen3:8b');
  const openjarvis = modelSelectionKey('openjarvis', 'qwen3:8b');
  render(
    <DesktopContextBar
      modelProviders={[
        { id: 'ollama', name: 'Ollama Local', models: [{ id: ollama, name: 'qwen3:8b' }] },
        { id: 'openjarvis', name: 'OpenJarvis Local', models: [{ id: openjarvis, name: 'qwen3:8b' }] },
      ]}
      activeModel={ollama}
      hasProvider
      staleModel={false}
      onModelChange={vi.fn()}
      onOpenSetup={vi.fn()}
      onSpeakChange={vi.fn()}
    />
  );
  fireEvent.click(screen.getByLabelText(TEXT.INSPECTOR_MODEL_LABEL));
  const search = screen.getByRole('combobox', { name: TEXT.LAUNCHER_MODEL_SEARCH_LABEL });
  fireEvent.change(search, { target: { value: 'openjarvis' } });
  const options = screen.getAllByRole('option', { name: 'qwen3:8b' });
  expect(options).toHaveLength(1);
  expect(options[0].getAttribute('aria-selected')).toBe('false');

  fireEvent.change(search, { target: { value: 'zzz-no-match' } });
  expect(screen.getByText(TEXT.LAUNCHER_MODEL_NO_MATCHES)).toBeTruthy();
  expect(screen.queryByRole('option')).toBeNull();
});

it('flags a saved model that no longer resolves in the context bar and the Session summary', () => {
  const stale = modelSelectionKey('retired', 'qwen2:7b');
  const props: InspectorProps = {
    live: null,
    liveTrace: { phase: null, startedAt: null, steps: [] },
    lastAssistant: null,
    lastUserAttachments: [],
    activeModel: null,
    savedModelId: stale,
    modelProviders: [
      { id: 'ollama', name: 'Ollama Local', models: [{ id: modelSelectionKey('ollama', 'qwen3:8b'), name: 'qwen3:8b' }] },
    ],
    onExport: vi.fn(),
  };
  const { rerender } = render(<Inspector {...props} />);
  expect(screen.getByRole('status').textContent).toBe(TEXT.INSPECTOR_MODEL_STALE);

  const resolved = modelSelectionKey('ollama', 'qwen3:8b');
  rerender(<Inspector {...props} activeModel={resolved} activeModelLabel="Ollama Local · qwen3:8b" savedModelId={resolved} />);
  expect(screen.queryByRole('status')).toBeNull();

  render(<DesktopContextBar modelProviders={props.modelProviders} activeModel={null} hasProvider staleModel onModelChange={vi.fn()} onOpenSetup={vi.fn()} onSpeakChange={vi.fn()} />);
  expect(screen.getByRole('status').textContent).toBe(TEXT.INSPECTOR_MODEL_STALE);
});

it('does not flag a conversation that never saved a model', () => {
  render(
    <Inspector
      live={null}
      liveTrace={{ phase: null, startedAt: null, steps: [] }}
      lastAssistant={null}
      lastUserAttachments={[]}
      activeModel={null}
      modelProviders={[]}
      onExport={vi.fn()}
    />
  );
  expect(screen.queryByRole('status')).toBeNull();
});
