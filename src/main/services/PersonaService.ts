import type { PrismaClient } from 'generated/prisma/client';
import { seedBuiltIns } from '@main/ai/personas/seed';
import {
  resolvePersonaForTurn,
  resolvePersonaOverride,
} from '@main/ai/personas/service';
import type {
  PersonaResolveInput,
  PersonaResolveOverrideInput,
  PersonaTurnSnapshot,
} from '@main/ai/personas/types';

/**
 * Plan 87d persona service.
 *
 * T1 owns the boot seed. T2 adds the one resolution entry point the turn
 * manager calls once per turn: pinned conversation → user default →
 * built-in default, with version/locale selection, the vendored restricted
 * renderer, same-persona last-good fallback and a frozen snapshot. Composition
 * and tool binding stay with the composer/resolver.
 */
export class PersonaService {
  constructor(private readonly getClient: () => PrismaClient) {}

  /** Idempotent by `seedKey`; never updates an existing row. */
  async seedBuiltIns(): Promise<number> {
    return seedBuiltIns(this.getClient());
  }

  /**
   * `null` means "persona off or old prompt path": the caller keeps reading
   * `metadata.systemPrompt` exactly as before (flag-off byte identity).
   */
  async resolveForTurn(input: PersonaResolveInput): Promise<PersonaTurnSnapshot | null> {
    return resolvePersonaForTurn(this.getClient(), input);
  }

  /** Regenerate/approval resume keeps the original persona version. */
  async resolveOverride(input: PersonaResolveOverrideInput): Promise<PersonaTurnSnapshot> {
    return resolvePersonaOverride(this.getClient(), input);
  }
}
