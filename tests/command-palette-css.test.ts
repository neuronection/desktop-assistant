import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/renderer/styles/chat-app.css'), 'utf8');

describe('CommandPalette layout inside ChatPanel', () => {
  it('caps the palette to the expanded window height instead of pushing the composer out', () => {
    expect(css).toMatch(
      /\[data-as="chat-panel"\]\[data-variant="bubble"\] \[data-as="command-palette"\]\s*\{[^}]*max-height:\s*min\(26rem, calc\(100dvh - 13rem\)\)/s
    );
    expect(css).toMatch(
      /\[data-as="chat-panel"\]\[data-variant="page"\] \[data-as="command-palette"\]\s*\{[^}]*max-height:\s*min\(26rem, calc\(100dvh - 15rem\)\)/s
    );
  });

  it('makes the result list the shrinkable scroll region while keeping help and hints fixed', () => {
    expect(css).toMatch(
      /\[data-as="chat-panel"\] \[data-as="command-palette"\] \[data-testid="command-list"\]\s*\{[^}]*flex:\s*0 1 auto[^}]*min-height:\s*0/s
    );
    expect(css).toMatch(
      /\[data-as="chat-panel"\] \[data-as="command-palette"\]\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*min-height:\s*0/s
    );
  });
});
