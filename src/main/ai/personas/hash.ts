import { createHash } from 'node:crypto';

/**
 * Plan 87d D3 — SHA-256 over the ordered message list the model receives,
 * matching the family/study form: `role\x1fcontent` joined by `\x1e`, then the
 * format marker. The persona version content hash is stored separately.
 */

export const PERSONA_PROMPT_HASH_FORMAT = 'persona-prompt-v1';

interface HashableMessage {
  role: string;
  content: unknown;
}

function contentPart(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return JSON.stringify(
      content.map((part) =>
        typeof part === 'string' ? part : ((part as { text?: unknown })?.text ?? '')
      ),
      undefined,
      0
    );
  }
  if (content === undefined || content === null) {
    return '';
  }
  return JSON.stringify(content);
}

export function personaPromptHash(messages: readonly HashableMessage[]): string {
  const parts = messages.map((message) => `${message.role}\x1f${contentPart(message.content)}`);
  return createHash('sha256')
    .update(`${parts.join('\x1e')}\x1e${PERSONA_PROMPT_HASH_FORMAT}`, 'utf8')
    .digest('hex');
}
