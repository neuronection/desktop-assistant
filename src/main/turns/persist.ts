import { MessageRole } from '@shared/database-types';
import type { TurnMetadata } from '@shared/turns';
import type { TurnContext, TurnManagerDeps } from './TurnManager';
import { sanitizeTraceSteps } from '@main/security/eventRouting';

const TRACE_STEP_CAP = 12;

export function capTraceSteps(steps: TurnMetadata['steps']): TurnMetadata['steps'] {
  if (!steps) {
    return steps;
  }
  return (sanitizeTraceSteps(steps) ?? [])
    .map((step) =>
      step.summary && step.summary.length > 160 ? { ...step, summary: `${step.summary.slice(0, 159)}…` } : step
    )
    .slice(0, TRACE_STEP_CAP);
}

export interface PersistTurnResult {
  ok: boolean;
  error?: string;
}

export async function persistTurn(
  deps: Pick<TurnManagerDeps, 'messages'>,
  ctx: Pick<
    TurnContext,
    | 'conversationId'
    | 'decision'
    | 'userMessageId'
    | 'branchedFrom'
    | 'request'
    | 'tempMessageId'
    | 'persona'
  >,
  data: { content: string; error?: string; metadata: TurnMetadata }
): Promise<PersistTurnResult> {
  if (!data.content && !data.error) {
    return { ok: true };
  }
  const metadata: TurnMetadata = {
    ...data.metadata,
    steps: capTraceSteps(data.metadata.steps),
    ...(ctx.decision ? { decision: ctx.decision } : {}),
    ...(ctx.persona ? { persona: ctx.persona.attribution } : {}),
    ...(ctx.branchedFrom ? { branchedFrom: ctx.branchedFrom } : {}),
  };
  try {
    await deps.messages.createMessage(
      data.content,
      MessageRole.ASSISTANT,
      ctx.conversationId,
      undefined,
      data.error,
      metadata,
      {
        id: ctx.tempMessageId,
        parentId: ctx.userMessageId,
        activate: ctx.request.branch?.kind === 'regenerate' ? 'always' : 'if-tip',
      }
    );
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Failed to persist assistant message:', error);
    return { ok: false, error: message };
  }
}
