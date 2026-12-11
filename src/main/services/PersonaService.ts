import type { PrismaClient } from 'generated/prisma/client';
import { seedBuiltIns } from '@main/ai/personas/seed';

/**
 * Plan 87d T1: the seed-only slice of the persona service.
 *
 * Resolution, composition, versioning and tool policy land in T2. This file
 * owns exactly one boot concern: creating the read-only built-in personas
 * (and their built-in default) after the schema lift, idempotently.
 */
export class PersonaService {
  constructor(private readonly getClient: () => PrismaClient) {}

  /** Idempotent by `seedKey`; never updates an existing row. */
  async seedBuiltIns(): Promise<number> {
    return seedBuiltIns(this.getClient());
  }
}
