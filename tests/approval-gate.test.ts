import { describe, expect, it, vi } from 'vitest';
import { APPROVAL_TIMEOUT_MS, ApprovalGate } from '@main/turns/approvalGate';

const request = {
  id: 'appr_0',
  toolName: 'web_fetch',
  args: {},
  summary: 'fetch',
  risk: 'read-only' as const,
  allowedDecisions: ['approve', 'reject'] as const,
};

describe('ApprovalGate settled outcome (DA-031)', () => {
  it('reports timedOut=true only for the auto-deny timer, not for user denials', async () => {
    vi.useFakeTimers();
    try {
      const timed = new ApprovalGate({} as never);
      const pending = timed.wait([request], new Promise<void>(() => undefined));
      await vi.advanceTimersByTimeAsync(APPROVAL_TIMEOUT_MS);
      await expect(pending).resolves.toMatchObject({ timedOut: true });

      const gate = new ApprovalGate({} as never);
      const decision = gate.wait([request], new Promise<void>(() => undefined));
      expect(gate.resolve({ decisions: [{ type: 'reject' }] })).toBe(true);
      await expect(decision).resolves.toMatchObject({ timedOut: false, resolution: { decisions: [{ type: 'reject' }] } });
    } finally {
      vi.useRealTimers();
    }
  });
});
