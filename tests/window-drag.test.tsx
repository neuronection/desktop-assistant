// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useWindowHeaderDrag } from '@renderer/chat-react/useWindowHeaderDrag';

function DragSurface() {
  const onPointerDown = useWindowHeaderDrag();
  return (
    <div data-testid="surface" onPointerDown={onPointerDown}>
      <div data-testid="background" />
      <button type="button" data-testid="control" />
      <div data-testid="no-drag" data-no-drag />
      <div data-testid="dialog" role="dialog" />
      <div data-testid="prevented" onPointerDown={(event) => event.preventDefault()} />
    </div>
  );
}

function mockDragApi() {
  const beginWindowMove = vi.fn();
  const updateWindowMove = vi.fn();
  const endWindowMove = vi.fn();
  window.electronAPI = {
    beginWindowMove,
    updateWindowMove,
    endWindowMove,
  } as unknown as typeof window.electronAPI;
  return { beginWindowMove, updateWindowMove, endWindowMove };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(cleanup);

describe('useWindowHeaderDrag', () => {
  it('sends absolute screen deltas once per change and finishes on pointerup or blur', () => {
    const api = mockDragApi();
    render(<DragSurface />);
    const background = screen.getByTestId('background');

    fireEvent.pointerDown(background, { button: 0, screenX: 100, screenY: 50 });
    expect(api.beginWindowMove).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(window, { screenX: 140, screenY: 70 });
    expect(api.updateWindowMove).toHaveBeenLastCalledWith(40, 20);
    fireEvent.pointerMove(window, { screenX: 140, screenY: 70 });
    expect(api.updateWindowMove).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(window);
    expect(api.endWindowMove).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(window, { screenX: 200, screenY: 200 });
    expect(api.updateWindowMove).toHaveBeenCalledTimes(1);

    api.beginWindowMove.mockClear();
    api.endWindowMove.mockClear();
    fireEvent.pointerDown(background, { button: 0, screenX: 10, screenY: 10 });
    window.dispatchEvent(new Event('blur'));
    expect(api.endWindowMove).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(window, { screenX: 30, screenY: 30 });
    expect(api.updateWindowMove).toHaveBeenCalledTimes(1);
  });

  it('ignores interactive controls, no-drag regions, dialogs and prevented pointerdowns', () => {
    const api = mockDragApi();
    render(<DragSurface />);
    for (const testId of ['control', 'no-drag', 'dialog', 'prevented']) {
      fireEvent.pointerDown(screen.getByTestId(testId), { button: 0, screenX: 10, screenY: 10 });
    }
    fireEvent.pointerDown(screen.getByTestId('background'), { button: 2, screenX: 10, screenY: 10 });
    expect(api.beginWindowMove).not.toHaveBeenCalled();
  });

  it('ignores a second drag start while one is active and cleans up on unmount', () => {
    const api = mockDragApi();
    const { unmount } = render(<DragSurface />);
    const background = screen.getByTestId('background');

    fireEvent.pointerDown(background, { button: 0, screenX: 20, screenY: 20 });
    fireEvent.pointerDown(background, { button: 0, screenX: 40, screenY: 40 });
    expect(api.beginWindowMove).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(window, { screenX: 60, screenY: 60 });
    expect(api.updateWindowMove).toHaveBeenLastCalledWith(40, 40);

    unmount();
    expect(api.endWindowMove).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(window, { screenX: 100, screenY: 100 });
    expect(api.updateWindowMove).toHaveBeenCalledTimes(1);
  });
});
