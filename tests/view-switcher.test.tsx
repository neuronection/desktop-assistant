// @vitest-environment jsdom
import { describe, expect, it, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { ViewSwitcher } from '@renderer/shared/ViewSwitcher';
import { TEXT } from '@shared/constants/text';

afterEach(cleanup);

describe('ViewSwitcher — one segmented control for the three views (plan 73)', () => {
  it('shows all three modes as icon segments with the current one pressed', () => {
    const onSelect = vi.fn();
    render(<ViewSwitcher current="expanded" onSelect={onSelect} />);

    expect(screen.getByRole('group', { name: TEXT.SWITCH_VIEW_ARIA })).toBeTruthy();
    const compact = screen.getByRole('button', { name: new RegExp(TEXT.VIEW_COMPACT) });
    const expanded = screen.getByRole('button', { name: new RegExp(TEXT.VIEW_EXPANDED) });
    const desktop = screen.getByRole('button', { name: new RegExp(TEXT.VIEW_DESKTOP) });
    expect(compact.getAttribute('aria-pressed')).toBe('false');
    expect(expanded.getAttribute('aria-pressed')).toBe('true');
    expect(desktop.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(desktop);
    expect(onSelect).toHaveBeenCalledWith('desktop');
  });

  it('shows the configured accelerator hints in aria labels and tooltips', () => {
    render(
      <ViewSwitcher
        current="compact"
        hints={{ expanded: 'Ctrl+E', desktop: 'Ctrl+D' }}
        onSelect={vi.fn()}
      />
    );
    const expanded = screen.getByRole('button', { name: new RegExp(TEXT.VIEW_EXPANDED) });
    const desktop = screen.getByRole('button', { name: new RegExp(TEXT.VIEW_DESKTOP) });
    const compact = screen.getByRole('button', { name: new RegExp(TEXT.VIEW_COMPACT) });
    expect(expanded.getAttribute('aria-label')).toContain('Ctrl+E');
    expect(expanded.getAttribute('title')).toContain('Ctrl+E');
    expect(desktop.getAttribute('title')).toContain('Ctrl+D');
    expect(compact.getAttribute('title')).toBe(TEXT.VIEW_COMPACT);
  });

  it('walks the segments with the arrow keys, Home and End', () => {
    render(<ViewSwitcher current="compact" onSelect={vi.fn()} />);
    const compact = screen.getByRole('button', { name: new RegExp(TEXT.VIEW_COMPACT) });
    const expanded = screen.getByRole('button', { name: new RegExp(TEXT.VIEW_EXPANDED) });
    const desktop = screen.getByRole('button', { name: new RegExp(TEXT.VIEW_DESKTOP) });
    compact.focus();
    fireEvent.keyDown(compact, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(expanded);
    fireEvent.keyDown(expanded, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(desktop);
    fireEvent.keyDown(desktop, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(expanded);
    fireEvent.keyDown(expanded, { key: 'End' });
    expect(document.activeElement).toBe(desktop);
    fireEvent.keyDown(desktop, { key: 'Home' });
    expect(document.activeElement).toBe(compact);
  });

  it('exposes an attention hint on a destination segment', () => {
    render(<ViewSwitcher current="compact" attention={{ expanded: true }} onSelect={vi.fn()} />);
    expect(
      screen
        .getByRole('button', { name: new RegExp(TEXT.VIEW_EXPANDED) })
        .getAttribute('data-expand-hint')
    ).toBe('true');
    expect(
      screen
        .getByRole('button', { name: new RegExp(TEXT.VIEW_DESKTOP) })
        .getAttribute('data-expand-hint')
    ).toBeNull();
  });

  it('flattens to a borderless toolbar group inside the compact composer', () => {
    render(<ViewSwitcher variant="toolbar" current="compact" onSelect={vi.fn()} />);
    const group = screen.getByRole('group', { name: TEXT.SWITCH_VIEW_ARIA });
    expect(group.getAttribute('data-variant')).toBe('toolbar');
    expect(group.className).toContain('da-view-switcher--toolbar');
  });

  it('is axe-clean', { timeout: 30_000 }, async () => {
    const { container } = render(<ViewSwitcher current="desktop" onSelect={vi.fn()} />);
    const results = await axe.run(container);
    expect(results.violations.map((violation) => violation.id).join(',')).toBe('');
  });
});
