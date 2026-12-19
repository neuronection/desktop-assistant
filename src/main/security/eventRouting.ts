import { createHash } from 'crypto';
import type { SpeechSnapshot } from '@shared/speech';
import type { LiveEvent } from '@shared/live';
import type { TurnEvent, TurnTraceStep } from '@shared/turns';
import type { AppWindowRole } from './windowRoles';

const TURN_EVENT_ROLES = new Set<AppWindowRole>(['launcher', 'desktop', 'overlay']);
const SPEECH_ROLES = new Set<AppWindowRole>(['launcher', 'desktop', 'settings', 'overlay', 'transport']);
const LIVE_ROLES = new Set<AppWindowRole>(['launcher', 'desktop', 'overlay', 'live-host', 'transport']);
const LIVE_TRANSCRIPT_ROLES = new Set<AppWindowRole>(['launcher', 'desktop', 'overlay']);
const DICTATION_ROLES = new Set<AppWindowRole>(['launcher', 'desktop', 'overlay']);

export function argsDigest(args: unknown): string {
  let serialized: string;
  try {
    serialized = JSON.stringify(args ?? null, (key, value) => {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
      }
      return value;
    });
  } catch {
    serialized = String(args);
  }
  return createHash('sha256').update(serialized ?? '').digest('hex').slice(0, 32);
}

export function sanitizeTraceStep(step: TurnTraceStep): TurnTraceStep {
  if (step.phase === 'tool_call' || step.phase === 'tool_result') {
    const { detail, response: _response, ...rest } = step;
    if (detail === undefined) {
      return rest;
    }
    return { ...rest, argsHash: argsDigest(detail) };
  }
  const { response: _response, ...rest } = step;
  return rest;
}

export function sanitizeTraceSteps(steps: TurnTraceStep[] | undefined): TurnTraceStep[] | undefined {
  return steps?.map(sanitizeTraceStep);
}

export function redactTurnEventForRole(event: TurnEvent, role: AppWindowRole): TurnEvent | null {
  if (!TURN_EVENT_ROLES.has(role)) {
    return null;
  }
  const redacted: TurnEvent = {
    ...event,
    ...(event.step ? { step: sanitizeTraceStep(event.step) } : {}),
    ...(event.steps ? { steps: sanitizeTraceSteps(event.steps) } : {}),
  };
  if (role === 'overlay') {
    delete redacted.interrupt;
    delete redacted.artifacts;
    if (redacted.phase === 'interrupt') {
      return redacted;
    }
  }
  return redacted;
}

export function speechSnapshotForRole(snapshot: SpeechSnapshot, role: AppWindowRole): SpeechSnapshot | null {
  if (!SPEECH_ROLES.has(role)) {
    return null;
  }
  if (role === 'overlay') {
    return snapshot;
  }
  return { ...snapshot, chunkText: '' };
}

export function liveEventForRole(event: LiveEvent, role: AppWindowRole): LiveEvent | null {
  if (!LIVE_ROLES.has(role)) {
    return null;
  }
  if (role === 'live-host' || role === 'transport') {
    if (event.type === 'state' || event.type === 'stop' || event.type === 'duck' || event.type === 'ended' || event.type === 'notice') {
      return event.type === 'notice' ? event : event;
    }
    return null;
  }
  if (event.type === 'transcript' || event.type === 'intent') {
    return LIVE_TRANSCRIPT_ROLES.has(role) ? event : null;
  }
  return event;
}

export function dictationStateForRole(role: AppWindowRole | null): boolean {
  return role !== null && DICTATION_ROLES.has(role);
}
