import { describe, expect, it } from 'vitest';
import type { TurnEvent, TurnTraceStep } from '@shared/turns';
import { SPEECH_INITIAL } from '@shared/speech';
import { LIVE_INITIAL } from '@shared/live';
import {
  argsDigest,
  dictationStateForRole,
  liveEventForRole,
  redactTurnEventForRole,
  sanitizeTraceStep,
  speechSnapshotForRole,
} from '@main/security/eventRouting';
import { capTraceSteps } from '@main/turns/persist';

const toolCall: TurnTraceStep = {
  id: 'tool_1',
  phase: 'tool_call',
  label: 'file_write',
  toolName: 'file_write',
  startedAt: 1000,
  summary: 'Write notes.txt',
  detail: { path: '/secret/notes.txt', content: 'TOP SECRET CONTENT' },
};

const toolResult: TurnTraceStep = {
  id: 'tool_1',
  phase: 'tool_result',
  label: 'file_write',
  toolName: 'file_write',
  startedAt: 1000,
  endedAt: 1100,
  summary: 'ok',
  detail: { path: '/secret/notes.txt' },
  response: 'FULL PRIVATE TOOL RESPONSE',
  status: 'ok',
};

const decisionStep: TurnTraceStep = {
  id: 'decision_1',
  phase: 'thinking',
  label: 'Decision',
  startedAt: 900,
  detail: { engine: 'needle', confidence: 0.9, band: 'act' },
  response: 'should not persist',
};

const event: TurnEvent = {
  tempMessageId: 'turn_1',
  conversationId: 'conv_1',
  seq: 1,
  phase: 'tool_call',
  step: toolCall,
  steps: [toolCall, toolResult],
  interrupt: { requests: [{ id: 'a', toolName: 'file_write', args: { secret: 'x' }, summary: 'Write', risk: 'state-changing', allowedDecisions: ['approve'] }], deadline: 5 },
  artifacts: [{ kind: 'file', path: '/secret/notes.txt', name: 'notes.txt' }],
};

describe('persisted and broadcast trace privacy (DA-006)', () => {
  it('strips raw tool args and result text and stores only a digest', () => {
    const call = sanitizeTraceStep(toolCall);
    expect(call.detail).toBeUndefined();
    expect(call.response).toBeUndefined();
    expect(call.argsHash).toBe(argsDigest(toolCall.detail));
    expect(call.summary).toBe('Write notes.txt');

    const result = sanitizeTraceStep(toolResult);
    expect(result.response).toBeUndefined();
    expect(result.detail).toBeUndefined();
    expect(result.argsHash).toBe(argsDigest(toolResult.detail));

    const decision = sanitizeTraceStep(decisionStep);
    expect(decision.detail).toEqual(decisionStep.detail);
    expect(decision.response).toBeUndefined();
  });

  it('capTraceSteps strips plaintext args/results before persisting metadata', () => {
    const persisted = capTraceSteps([toolCall, toolResult, decisionStep]);
    expect(JSON.stringify(persisted)).not.toContain('TOP SECRET');
    expect(JSON.stringify(persisted)).not.toContain('FULL PRIVATE');
    expect(persisted?.[0].argsHash).toBe(argsDigest(toolCall.detail));
    expect(persisted?.[1].response).toBeUndefined();
    expect(persisted?.[2].detail).toEqual(decisionStep.detail);
  });

  it('routes turn events only to chat roles and strips interrupt/artifacts from the overlay', () => {
    expect(redactTurnEventForRole(event, 'pack')).toBeNull();
    expect(redactTurnEventForRole(event, 'result')).toBeNull();
    expect(redactTurnEventForRole(event, 'live-host')).toBeNull();

    const launcher = redactTurnEventForRole(event, 'launcher');
    expect(launcher?.interrupt?.requests[0].args).toEqual({ secret: 'x' });
    expect(JSON.stringify(launcher?.steps)).not.toContain('TOP SECRET');

    const overlay = redactTurnEventForRole(event, 'overlay');
    expect(overlay?.interrupt).toBeUndefined();
    expect(overlay?.artifacts).toBeUndefined();
    expect(JSON.stringify(overlay?.step)).not.toContain('TOP SECRET');
  });

  it('redacts speech chunk text for non-overlay consumers and withholds it from pack/result', () => {
    const snapshot = { ...SPEECH_INITIAL, state: 'speaking' as const, chunkText: 'private reply text' };
    expect(speechSnapshotForRole(snapshot, 'overlay')?.chunkText).toBe('private reply text');
    expect(speechSnapshotForRole(snapshot, 'launcher')?.chunkText).toBe('');
    expect(speechSnapshotForRole(snapshot, 'settings')?.chunkText).toBe('');
    expect(speechSnapshotForRole(snapshot, 'pack')).toBeNull();
    expect(speechSnapshotForRole(snapshot, 'result')).toBeNull();
  });

  it('routes live transcripts/intents to chat roles only and dictation state to chat roles', () => {
    const transcript = { type: 'transcript' as const, text: 'spoken secret', final: true };
    expect(liveEventForRole(transcript, 'overlay')).toEqual(transcript);
    expect(liveEventForRole(transcript, 'launcher')).toEqual(transcript);
    expect(liveEventForRole(transcript, 'live-host')).toBeNull();
    expect(liveEventForRole(transcript, 'pack')).toBeNull();
    expect(liveEventForRole({ type: 'state', snapshot: LIVE_INITIAL }, 'transport')).not.toBeNull();
    expect(liveEventForRole({ type: 'state', snapshot: LIVE_INITIAL }, 'pack')).toBeNull();

    expect(dictationStateForRole('launcher')).toBe(true);
    expect(dictationStateForRole('overlay')).toBe(true);
    expect(dictationStateForRole('pack')).toBe(false);
    expect(dictationStateForRole('result')).toBe(false);
    expect(dictationStateForRole(null)).toBe(false);
  });
});
