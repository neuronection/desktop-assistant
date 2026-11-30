import { z } from 'zod';
import type { NativeToolDefinition } from '../types';
import { getMemoryService } from '@main/services/MemoryService';
import { TEXT, interpolate } from '@shared/constants/text';

const schema = z
  .object({
    id: z.string().optional().describe('Memory id as returned by memory_list/memory_search.'),
    content: z.string().optional().describe('Exact memory text to remove (no wildcards).'),
  })
  .refine((args) => (args.id !== undefined) !== (args.content !== undefined), {
    message: 'Provide exactly one of id or content.',
  });

export const memoryForgetTool: NativeToolDefinition<{ id?: string; content?: string }> = {
  name: 'memory_forget',
  description:
    'Delete one stored memory by its id or by its exact content. Use when the user asks to forget something. Every call requires user approval.',
  schema,
  risk: 'state-changing',
  category: 'memory',
  timeoutMs: 5_000,
  summarize: (args) =>
    args.id
      ? interpolate(TEXT.MEMORY_FORGET_SUMMARY_ID, { id: args.id })
      : interpolate(TEXT.MEMORY_FORGET_SUMMARY_CONTENT, { content: args.content?.slice(0, 60) ?? '' }),
  async exec(args) {
    const forgotten = args.id !== undefined
      ? await getMemoryService().forgetById(args.id)
      : await getMemoryService().forgetByContent(args.content ?? '');
    return forgotten ? TEXT.MEMORY_FORGET_DONE : TEXT.MEMORY_FORGET_NONE;
  },
};
