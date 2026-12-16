import type { ConversationService } from '@main/services/ConversationService';
import type { MainConfigService } from '@main/services/ConfigService';
import type { PersonaService } from '@main/services/PersonaService';
import type { PersonaMediaService } from '@main/services/PersonaMediaService';
import type { PersonaLocalizer } from '@main/ai/personas/localize';
import type { PersonaBootstrapView, PersonaToolCatalogEntry } from '@shared/types';
import { IPC } from '@shared/ipc/registry';
import { register as registerChannel } from './register';

/**
 * Plan 87d T3 — the typed persona IPC surface.
 *
 * Request shapes are validated once by the registry (zod) before a handler
 * runs. Domain refusals are typed results (`read_only`, `duplicate_name`, …)
 * rather than stack traces. Every write goes through `PersonaService`; a
 * conversation switch goes through `ConversationService` so the next turn
 * resolves the new pin.
 */

export interface PersonasIpcDeps {
  personaService: PersonaService;
  conversationService: ConversationService;
  configService: Pick<MainConfigService, 'getConfig'>;
  /** Native catalog projected for the settings matrix/bootstrap payload. */
  toolCatalog?: () => PersonaToolCatalogEntry[];
  /** True while the turn manager waits on a tool approval in that conversation. */
  hasPendingApproval?: (conversationId: string) => boolean;
  /** Push `{ personaId }` to every window after a successful tombstone. */
  broadcastPersonaDeleted?: (payload: { personaId: string }) => void;
  /** Plan 253 local content-addressed persona media store. */
  mediaService?: PersonaMediaService;
  /** Plan 250 draft-only metadata localizer (gateway/task/budget/audit path). */
  localizer?: Pick<PersonaLocalizer, 'localize'>;
}

type RegisterFn = typeof registerChannel;

const EMPTY_BOOTSTRAP: PersonaBootstrapView = {
  enabled: false,
  personas: [],
  defaultPersonaId: null,
  pinned: { personaId: null, locale: null },
  toolCatalog: [],
  unavailableTools: [],
};

export function registerPersonasIpc(deps: PersonasIpcDeps, registerFn: RegisterFn = registerChannel): void {
  const { personaService, conversationService, configService } = deps;
  const register = registerFn;
  const enabled = (): boolean => configService.getConfig().personas?.enabled === true;
  const defaultId = (): string | null => configService.getConfig().personas?.defaultPersonaId ?? null;

  register(IPC['personas:bootstrap'], async (_event, conversationId?: string) => {
    if (!enabled()) {
      return EMPTY_BOOTSTRAP;
    }
    const catalog = deps.toolCatalog?.() ?? [];
    return personaService.bootstrap(conversationId, configService.getConfig(), catalog);
  });

  register(IPC['personas:list'], async () => {
    if (!enabled()) {
      return [];
    }
    return personaService.list(defaultId());
  });

  register(IPC['personas:get'], async (_event, id: string) => {
    if (!enabled()) {
      return { ok: false as const, error: 'disabled' as const };
    }
    return personaService.get(id, defaultId());
  });

  register(IPC['personas:create'], async (_event, input) => {
    if (!enabled()) {
      return { ok: false as const, error: 'disabled' as const };
    }
    return personaService.create(input);
  });

  register(IPC['personas:update'], async (_event, id: string, input) => {
    if (!enabled()) {
      return { ok: false as const, error: 'disabled' as const };
    }
    return personaService.update(id, input);
  });

  register(IPC['personas:review-locale'], async (_event, id: string, input) => {
    if (!enabled()) {
      return { ok: false as const, error: 'disabled' as const };
    }
    return personaService.reviewLocale(id, input);
  });

  register(IPC['personas:localize'], async (_event, request) => {
    if (!enabled()) {
      return { ok: false as const, error: 'localize_disabled' as const };
    }
    const personasSettings = configService.getConfig().personas;
    if (personasSettings?.enabled !== true || personasSettings?.localizeEnabled !== true) {
      return { ok: false as const, error: 'localize_disabled' as const };
    }
    if (!deps.localizer) {
      return { ok: false as const, error: 'localize_unassigned' as const };
    }
    return deps.localizer.localize(request);
  });

  register(IPC['personas:delete'], async (_event, id: string) => {
    if (!enabled()) {
      return { ok: false as const, error: 'disabled' as const };
    }
    const result = await personaService.remove(id);
    if (result.ok) {
      deps.broadcastPersonaDeleted?.({ personaId: id });
    }
    return result;
  });

  register(IPC['personas:duplicate'], async (_event, id: string, input) => {
    if (!enabled()) {
      return { ok: false as const, error: 'disabled' as const };
    }
    return personaService.duplicate(id, input ?? {});
  });

  register(IPC['personas:set-default'], async (_event, input: { personaId: string }) => {
    if (!enabled()) {
      return { ok: false, defaultPersonaId: null, error: 'disabled' as const };
    }
    return personaService.setDefault(input.personaId);
  });

  register(IPC['personaMedia:upload'], async (_event, input) => {
    if (configService.getConfig().personas?.mediaUploadEnabled === false) {
      return { ok: false as const, error: 'disabled' as const, reason: 'media_upload_disabled' };
    }
    if (!deps.mediaService) {
      return { ok: false as const, error: 'disabled' as const, reason: 'media_unavailable' };
    }
    return deps.mediaService.upload(input.kind, {
      dataUrl: input.dataUrl,
      ...(input.thumbDataUrl !== undefined ? { thumbDataUrl: input.thumbDataUrl } : {}),
    });
  });

  register(IPC['personaMedia:read'], async (_event, input) => {
    if (!deps.mediaService) {
      return { ok: false as const, error: 'disabled' as const, reason: 'media_unavailable' };
    }
    return deps.mediaService.readDataUrl({ assetId: input.assetId });
  });

  register(IPC['personaMedia:delete'], async (_event, input) => {
    if (!deps.mediaService) {
      return { ok: false as const, error: 'disabled' as const, reason: 'media_unavailable' };
    }
    return deps.mediaService.deleteUnreferenced(input);
  });

  register(IPC['personaMedia:export-bundle'], async () => {
    if (!deps.mediaService) {
      return { version: 1 as const, assets: [] };
    }
    return deps.mediaService.exportBundle();
  });

  register(IPC['personaMedia:import-bundle'], async (_event, bundle) => {
    if (!deps.mediaService) {
      return { ok: false as const, error: 'disabled' as const, reason: 'media_unavailable' };
    }
    return deps.mediaService.importBundle(bundle);
  });

  register(IPC['personas:export-portable-media'], async (_event, id) => {
    return personaService.exportPortableMedia(id);
  });

  register(IPC['personas:set-conversation'], async (_event, conversationId: string, input: { personaId: string; locale?: string | null }) => {
    if (!enabled()) {
      return { ok: false as const, error: 'disabled' as const };
    }
    if (deps.hasPendingApproval?.(conversationId)) {
      return { ok: false as const, error: 'approval_pending' as const };
    }
    const conversation = await conversationService.getConversationById(conversationId);
    if (!conversation) {
      return { ok: false as const, error: 'not_found' as const };
    }
    const persona = await personaService.get(input.personaId, defaultId());
    if (!persona.ok || persona.persona.status !== 'published') {
      return { ok: false as const, error: 'persona_unavailable' as const };
    }
    const locale = typeof input.locale === 'string' ? input.locale : null;
    await conversationService.setConversationPersona(conversationId, input.personaId, locale);
    return {
      ok: true as const,
      pin: { conversationId, personaId: input.personaId, locale },
    };
  });
}
