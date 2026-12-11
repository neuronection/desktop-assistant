import type { z } from 'zod';
import type { ToolCategory, ToolRiskClass } from '@shared/turns';

export type { ToolRiskClass };

export type ToolResultBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string; mimeType?: string }
  | { type: 'image'; source_type: 'base64'; data: string; mime_type: string };

export type ToolResult = string | ToolResultBlock[];

export interface ToolExecContext {
  signal?: AbortSignal;
  /** User-granted filesystem roots file tools may touch (main-injected). */
  grantedRoots?: string[];
  /** Capture-on-write hook (main-injected); absent in unit tests and direct tool runs. */
  captureFile?: (path: string) => Promise<void>;
}

export interface NativeToolDefinition<A extends Record<string, unknown> = Record<string, unknown>> {
  name: string;
  description: string;
  schema: z.ZodType<A>;
  risk: ToolRiskClass;
  /** Functional grouping for the Tools settings (files/system/desktop/network/power). */
  category: ToolCategory;
  /**
   * Plan 87d §7.1 persona metadata. All fields default in the registry so the
   * existing native catalog keeps today's behavior without per-file edits:
   * internal=false, personaSelectable=true, alwaysOn=false, defaultEnabled=true.
   */
  internal?: boolean;
  /** False for infrastructure and (v1) MCP/command tools — never a persona row. */
  personaSelectable?: boolean;
  /** Unioned after the persona intersection; ∅ in desktop v1 (Q2). */
  alwaysOn?: boolean;
  /** Backfill true for every currently chat-bindable native tool. */
  defaultEnabled?: boolean;
  /** Users may edit the arguments on the desktop approval card. */
  editableArgs?: boolean;
  /**
   * Arg keys holding filesystem paths for tools confined to granted
   * roots. When such a path is outside the granted roots, the policy
   * engine raises a HITL access request instead of a hard failure.
   */
  pathArgs?: string[];
  /** Owning tool app (plan 15 attribution) — set at registration time by app-backed native tooling. */
  appId?: string;
  summarize(args: A): string;
  exec(args: A, ctx: ToolExecContext): Promise<ToolResult>;
  timeoutMs?: number;
  /**
   * Per-call budget; wins over `timeoutMs`. Interactive tools wait on the
   * user, so their ceiling depends on the arguments.
   */
  timeoutFor?(args: A): number;
  resultCharCap?: number;
}

export interface NativeToolMetadata {
  category: ToolCategory;
  internal: boolean;
  personaSelectable: boolean;
  alwaysOn: boolean;
  defaultEnabled: boolean;
}

/** Defaults make every existing native chat tool selectable and on by default. */
export function resolveToolMetadata(def: NativeToolDefinition): NativeToolMetadata {
  return {
    category: def.category,
    internal: def.internal === true,
    personaSelectable: def.personaSelectable !== false,
    alwaysOn: def.alwaysOn === true,
    defaultEnabled: def.defaultEnabled !== false,
  };
}
