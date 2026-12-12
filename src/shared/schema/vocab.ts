import { z } from 'zod';

export const EMBEDDING_KINDS = ['message', 'memory', 'doc-chunk'] as const;
export const embeddingKindSchema = z.enum(EMBEDDING_KINDS);
export type EmbeddingKind = z.infer<typeof embeddingKindSchema>;

export const NOTIFICATION_KINDS = ['system', 'schedule', 'pack-run', 'download', 'memory', 'tool'] as const;
export const notificationKindSchema = z.enum(NOTIFICATION_KINDS);
export type NotificationKind = z.infer<typeof notificationKindSchema>;

export const NOTIFICATION_SEVERITIES = ['info', 'success', 'warn', 'error'] as const;
export const notificationSeveritySchema = z.enum(NOTIFICATION_SEVERITIES);
export type NotificationSeverity = z.infer<typeof notificationSeveritySchema>;

export const NOTIFICATION_CLICK_ACTIONS = [
  'none',
  'open-conversation',
  'open-settings',
  'open-pack-report',
  'open-path',
] as const;
export const notificationClickActionSchema = z.enum(NOTIFICATION_CLICK_ACTIONS);
export type NotificationClickAction = z.infer<typeof notificationClickActionSchema>;

export const APP_INSTANCE_KINDS = ['tool', 'mcp', 'pack'] as const;
export const appInstanceKindSchema = z.enum(APP_INSTANCE_KINDS);
export type AppInstanceKind = z.infer<typeof appInstanceKindSchema>;

export const APP_INSTANCE_STATUSES = ['ok', 'degraded', 'failing', 'stale'] as const;
export const appInstanceStatusSchema = z.enum(APP_INSTANCE_STATUSES);
export type AppInstanceStatus = z.infer<typeof appInstanceStatusSchema>;

export const AUTOMATION_OUTCOMES = ['ok', 'failed', 'skipped'] as const;
export const automationOutcomeSchema = z.enum(AUTOMATION_OUTCOMES);
export type AutomationOutcome = z.infer<typeof automationOutcomeSchema>;

export const CONNECTOR_KINDS = ['google-calendar', 'nextcloud', 'email', 'generic'] as const;
export const connectorKindSchema = z.enum(CONNECTOR_KINDS);
export type ConnectorKind = z.infer<typeof connectorKindSchema>;

export const CONNECTOR_AUTH_KINDS = ['oauth2', 'app-password', 'token'] as const;
export const connectorAuthKindSchema = z.enum(CONNECTOR_AUTH_KINDS);
export type ConnectorAuthKind = z.infer<typeof connectorAuthKindSchema>;

// Plan 87d local personas. Desktop has no tenant/system scope: the UI badge
// reads "Built-in" and user-owned rows use 'user'.
export const PERSONA_SCOPES = ['built-in', 'user'] as const;
export const personaScopeSchema = z.enum(PERSONA_SCOPES);
export type PersonaScope = z.infer<typeof personaScopeSchema>;

export const PERSONA_STATUSES = ['draft', 'published', 'archived'] as const;
export const personaStatusSchema = z.enum(PERSONA_STATUSES);
export type PersonaStatus = z.infer<typeof personaStatusSchema>;

export const PERSONA_TEMPLATE_ENGINES = ['restricted', 'jinja_sandboxed'] as const;
export const personaTemplateEngineSchema = z.enum(PERSONA_TEMPLATE_ENGINES);
export type PersonaTemplateEngine = z.infer<typeof personaTemplateEngineSchema>;

export const PERSONA_LOCALE_STATUSES = ['draft', 'published', 'superseded'] as const;
export const personaLocaleStatusSchema = z.enum(PERSONA_LOCALE_STATUSES);
export type PersonaLocaleStatus = z.infer<typeof personaLocaleStatusSchema>;

export const PERSONA_LOCALE_SOURCES = ['authored', 'machine'] as const;
export const personaLocaleSourceSchema = z.enum(PERSONA_LOCALE_SOURCES);
export type PersonaLocaleSource = z.infer<typeof personaLocaleSourceSchema>;

export const PERSONA_TOOL_MODES = ['inherit', 'allow', 'deny'] as const;
export const personaToolModeSchema = z.enum(PERSONA_TOOL_MODES);
export type PersonaToolMode = z.infer<typeof personaToolModeSchema>;

export const PERSONA_SKILL_ACTIVATIONS = ['always', 'available', 'manual', 'off'] as const;
export const personaSkillActivationSchema = z.enum(PERSONA_SKILL_ACTIVATIONS);
export type PersonaSkillActivation = z.infer<typeof personaSkillActivationSchema>;
