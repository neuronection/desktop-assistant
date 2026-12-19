import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/renderer/styles/chat-app.css'), 'utf8');

describe('inline message editor contrast styling', () => {
  it('gives the editing bubble an opaque raised surface and full transcript width', () => {
    expect(css).toMatch(
      /\[data-as="chat-message-bubble"\]:has\(\[data-as="chat-message-editor"\]\)\s*\{[^}]*width:\s*100%[^}]*background:\s*var\(--as-surface-raised\)[^}]*color:\s*var\(--as-fg\)/s
    );
  });

  it('renders the editor textarea on the input surface with themed foreground and auto-growing height', () => {
    expect(css).toMatch(
      /\[data-as="chat-message-editor"\] textarea\s*\{[^}]*min-height:\s*5\.5rem[^}]*max-height:\s*min\(40vh, 14rem\)[^}]*field-sizing:\s*content[^}]*background:\s*var\(--settings-input-bg, var\(--as-surface\)\)[^}]*color:\s*var\(--as-fg\)/s
    );
    expect(css).toMatch(
      /\[data-as="chat-message-editor"\] textarea::placeholder\s*\{[^}]*color:\s*var\(--as-muted-fg\)/s
    );
  });

  it('separates cancel and save buttons with visible borders and high-contrast fills', () => {
    expect(css).toMatch(
      /\[data-as="chat-message-editor"\] > div:last-child > button:first-child\s*\{[^}]*background:\s*var\(--as-surface\)[^}]*color:\s*var\(--as-fg\)/s
    );
    expect(css).toMatch(
      /\[data-as="chat-message-editor"\] > div:last-child > button:last-child\s*\{[^}]*background:\s*var\(--as-fg\)[^}]*color:\s*var\(--as-surface-raised\)/s
    );
  });
});
