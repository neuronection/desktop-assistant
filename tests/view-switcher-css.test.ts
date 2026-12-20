import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/renderer/styles/chat-app.css'), 'utf8');

describe('ViewSwitcher styling', () => {
  it('marks the active segment with a tint instead of a nested border ring', () => {
    expect(css).toMatch(
      /\.da-view-switcher-button\[aria-pressed='true'\],\s*\.da-view-switcher-button\[data-expand-hint='true'\]\s*\{[^}]*background:\s*color-mix\(in srgb, var\(--as-primary\) 16%, transparent\)[^}]*color:\s*var\(--as-primary\)/s
    );
    expect(css).not.toContain("box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--as-primary) 38%, transparent)");
  });

  it('renders the toolbar variant without its own container border or fill', () => {
    expect(css).toMatch(
      /\.da-view-switcher--toolbar\s*\{[^}]*padding:\s*0[^}]*border:\s*0[^}]*background:\s*transparent/s
    );
    expect(css).toMatch(
      /\.da-view-switcher--toolbar \.da-view-switcher-button\s*\{[^}]*width:\s*28px[^}]*height:\s*28px/s
    );
  });
});
