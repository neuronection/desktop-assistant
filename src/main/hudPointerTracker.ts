import { execFile, spawn, type ChildProcess } from 'child_process';

export interface HudPointerPoint {
  x: number;
  y: number;
}

/** Parse `xinput test-xi2 --root` lines into screen points. */
export function consumeHudPointerMotion(buffer: string): { points: HudPointerPoint[]; rest: string } {
  const lines = buffer.split('\n');
  const rest = lines.pop() ?? '';
  const points: HudPointerPoint[] = [];
  for (const line of lines) {
    const match = /^\s*root:\s*(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\s*$/.exec(line);
    if (!match) {
      continue;
    }
    points.push({ x: Math.round(Number(match[1])), y: Math.round(Number(match[2])) });
  }
  return { points, rest };
}

function parseXdotoolLocation(stdout: string): HudPointerPoint | null {
  const x = /^X=(-?\d+)$/m.exec(stdout)?.[1];
  const y = /^Y=(-?\d+)$/m.exec(stdout)?.[1];
  if (x === undefined || y === undefined) {
    return null;
  }
  return { x: Number(x), y: Number(y) };
}

/**
 * Global pointer position on Linux/X11.
 *
 * Electron's `screen.getCursorScreenPoint()` is backed by Chromium's cached
 * pointer, which stops updating while the HUD ignores mouse events and the
 * app has no interactive window under the pointer. A click-through HUD
 * therefore cannot discover the cursor re-entering its visible face from that
 * API — watch XInput2 root motion instead, with a one-shot xdotool query for
 * the initial position.
 */
export class HudPointerTracker {
  private child: ChildProcess | null = null;
  private buffer = '';
  private listener: ((point: HudPointerPoint) => void) | null = null;
  private failed = false;

  public static supported(): boolean {
    return process.platform === 'linux' && !!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
  }

  public start(listener: (point: HudPointerPoint) => void): boolean {
    if (this.child || this.failed || !HudPointerTracker.supported()) {
      return this.child !== null;
    }
    this.listener = listener;
    try {
      const child = spawn('xinput', ['test-xi2', '--root'], { stdio: ['ignore', 'pipe', 'ignore'] });
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        const parsed = consumeHudPointerMotion(this.buffer + chunk);
        this.buffer = parsed.rest;
        for (const point of parsed.points) {
          this.listener?.(point);
        }
      });
      child.on('error', () => {
        this.failed = true;
        this.child = null;
      });
      child.on('exit', () => {
        if (this.child === child) {
          this.child = null;
          this.buffer = '';
        }
      });
      this.child = child;
      this.queryInitial((point) => {
        if (this.listener === listener) {
          listener(point);
        }
      });
      return true;
    } catch {
      this.failed = true;
      return false;
    }
  }

  public queryInitial(listener: (point: HudPointerPoint) => void): void {
    try {
      execFile('xdotool', ['getmouselocation', '--shell'], { timeout: 1000 }, (error, stdout) => {
        if (error) {
          return;
        }
        const point = parseXdotoolLocation(String(stdout));
        if (point) {
          listener(point);
        }
      });
    } catch {
      // Optional initial-position helper; motion events still arrive.
    }
  }

  public stop(): void {
    this.listener = null;
    this.buffer = '';
    if (this.child) {
      const child = this.child;
      this.child = null;
      try {
        child.kill();
      } catch {
        // Already gone.
      }
    }
  }
}
