-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,
    "activeRootId" TEXT,
    "personaId" TEXT,
    "personaLocale" TEXT,
    "promptImportedAt" DATETIME
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "content" TEXT NOT NULL,
    "attachments" JSONB,
    "metadata" JSONB,
    "error" TEXT,
    "role" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "parentId" TEXT,
    "activeChildId" TEXT,
    CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AiCall" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "task" TEXT NOT NULL,
    "providerId" TEXT,
    "model" TEXT NOT NULL,
    "resolvedModel" TEXT,
    "durationMs" INTEGER NOT NULL,
    "outcome" TEXT NOT NULL,
    "error" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "costMicros" INTEGER,
    "usageSource" TEXT NOT NULL DEFAULT 'unknown',
    "estimateMethod" TEXT,
    "priceSource" TEXT,
    "priceVersion" TEXT,
    "conversationId" TEXT,
    "messageId" TEXT,
    "personaId" TEXT,
    "personaVersionId" TEXT,
    "personaLocale" TEXT,
    "promptHash" TEXT,
    "skillVersionIds" JSONB,
    "boundToolKeys" JSONB,
    "toolPolicyHash" TEXT,
    "fallbackFrom" TEXT,
    "fallbackTo" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ToolCall" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversationId" TEXT,
    "messageId" TEXT,
    "tool" TEXT NOT NULL,
    "argsHash" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "approvedBy" TEXT NOT NULL,
    "mcpServer" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ClipboardEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ciphertext" TEXT NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "FileSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "path" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "existed" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ToolResult" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversationId" TEXT,
    "messageId" TEXT,
    "tool" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "imagePaths" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Checkpoint" (
    "threadId" TEXT NOT NULL,
    "checkpointNs" TEXT NOT NULL DEFAULT '',
    "checkpointId" TEXT NOT NULL,
    "parentCheckpointId" TEXT,
    "type" TEXT,
    "checkpoint" BLOB NOT NULL,
    "metadata" BLOB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("threadId", "checkpointNs", "checkpointId")
);

-- CreateTable
CREATE TABLE "CheckpointWrite" (
    "threadId" TEXT NOT NULL,
    "checkpointNs" TEXT NOT NULL DEFAULT '',
    "checkpointId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "taskPath" TEXT NOT NULL DEFAULT '',
    "idx" INTEGER NOT NULL,
    "channel" TEXT NOT NULL,
    "type" TEXT,
    "blob" BLOB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("threadId", "checkpointNs", "checkpointId", "taskId", "idx")
);

-- CreateTable
CREATE TABLE "Memory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "content" TEXT NOT NULL,
    "tags" JSONB,
    "source" TEXT NOT NULL,
    "conversationId" TEXT,
    "mergedFrom" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "GraphNodeRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "flow" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "node" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "resumed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "CommandInvocation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "commandId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "args" JSONB,
    "outcome" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Schedule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'prompt',
    "packId" TEXT,
    "rootPath" TEXT,
    "spec" JSONB NOT NULL,
    "timezone" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" DATETIME,
    "lastOutcome" TEXT,
    "conversationId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "DocChunk" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "root" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "mtimeMs" REAL NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MiniAppRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "packId" TEXT NOT NULL,
    "packVersion" TEXT NOT NULL,
    "rootPath" TEXT NOT NULL,
    "configHash" TEXT NOT NULL,
    "engineId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "totals" JSONB,
    "execution" JSONB,
    "estimateCalls" INTEGER NOT NULL DEFAULT 0,
    "actualCalls" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "conversationId" TEXT,
    "disallowArm" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "finishedAt" DATETIME
);

-- CreateTable
CREATE TABLE "MiniAppRunItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "packVersion" TEXT NOT NULL,
    "configHash" TEXT NOT NULL,
    "engineId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "relPath" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "confidence" REAL,
    "decidedBy" TEXT NOT NULL,
    "evidence" JSONB,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MiniAppFeedback" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "packId" TEXT NOT NULL,
    "rootPath" TEXT NOT NULL,
    "relPath" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MiniAppProposal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "verb" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "outcome" JSONB,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "resolvedAt" DATETIME
);

-- CreateTable
CREATE TABLE "MiniAppQuarantine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "proposalId" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "relPath" TEXT NOT NULL,
    "originPath" TEXT NOT NULL,
    "quarantinePath" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "movedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "restoredAt" DATETIME
);

-- CreateTable
CREATE TABLE "MiniAppWindow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "packId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "closeReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "closedAt" DATETIME
);

-- CreateTable
CREATE TABLE "MiniAppSandboxRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "packId" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "pid" INTEGER NOT NULL,
    "op" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "finishedAt" DATETIME
);

-- CreateTable
CREATE TABLE "MiniAppSandboxCall" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "packId" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "argsHash" TEXT NOT NULL,
    "callNumber" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "errorCode" TEXT,
    "durationMs" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "MiniAppSandboxState" (
    "packId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("packId", "key")
);

-- CreateTable
CREATE TABLE "Embedding" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "dims" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "vector" BLOB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "sourceRef" TEXT,
    "clickAction" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "readAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "AppInstanceStatus" (
    "appId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "lastSuccessAt" DATETIME,
    "lastFailureAt" DATETIME,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("appId", "kind")
);

-- CreateTable
CREATE TABLE "Automation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "trigger" JSONB NOT NULL,
    "action" JSONB NOT NULL,
    "lastFiredAt" DATETIME,
    "lastOutcome" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ConnectorAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "connectorKind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "authKind" TEXT NOT NULL,
    "keyringRef" TEXT NOT NULL,
    "expiresAt" DATETIME,
    "scopes" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ConnectorAudit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Persona" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "seedKey" TEXT,
    "scope" TEXT NOT NULL,
    "ownerId" TEXT,
    "name" TEXT NOT NULL,
    "nameNormalized" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "icon" TEXT NOT NULL DEFAULT 'sparkles',
    "accent" TEXT NOT NULL DEFAULT 'neutral',
    "avatar" JSONB,
    "tags" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'published',
    "deletedAt" DATETIME,
    "currentVersionId" TEXT,
    "forkedFromId" TEXT,
    "copyable" BOOLEAN NOT NULL DEFAULT true,
    "importedFromConversationId" TEXT,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CHECK ("scope" IN ('built-in', 'user')),
    CHECK ("status" IN ('draft', 'published', 'archived')),
    CHECK (("scope" = 'built-in' AND "ownerId" IS NULL) OR ("scope" = 'user' AND "ownerId" IS NOT NULL))
);

-- CreateTable
CREATE TABLE "PersonaVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "personaId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "defaultLocale" TEXT NOT NULL DEFAULT 'en',
    "promptTemplate" TEXT NOT NULL DEFAULT '',
    "templateEngine" TEXT NOT NULL DEFAULT 'restricted',
    "variablesSchema" JSONB NOT NULL DEFAULT '{}',
    "responseLanguage" TEXT NOT NULL DEFAULT 'auto',
    "languageNotes" TEXT NOT NULL DEFAULT '',
    "generationConfig" JSONB NOT NULL DEFAULT '{}',
    "contentHash" TEXT NOT NULL,
    "publishedAt" DATETIME,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PersonaVersion_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "Persona" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("templateEngine" IN ('restricted', 'jinja_sandboxed'))
);

-- CreateTable
CREATE TABLE "PersonaLocale" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "versionId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "languageNotes" TEXT NOT NULL DEFAULT '',
    "promptTemplate" TEXT,
    "status" TEXT NOT NULL DEFAULT 'published',
    "source" TEXT NOT NULL DEFAULT 'authored',
    "sourceHash" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" DATETIME,
    "contentHash" TEXT NOT NULL,
    CONSTRAINT "PersonaLocale_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PersonaVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("status" IN ('draft', 'published', 'superseded')),
    CHECK ("source" IN ('authored', 'machine'))
);

-- CreateTable
CREATE TABLE "PersonaToolRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "versionId" TEXT NOT NULL,
    "toolKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'inherit',
    "configProfileId" TEXT,
    CONSTRAINT "PersonaToolRule_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PersonaVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("mode" IN ('inherit', 'allow', 'deny'))
);

-- CreateTable
CREATE TABLE "PersonaSkillDefault" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "versionId" TEXT NOT NULL,
    "skillKey" TEXT NOT NULL,
    "skillVersionId" TEXT,
    "activation" TEXT NOT NULL DEFAULT 'off',
    "variables" JSONB NOT NULL DEFAULT '{}',
    "priority" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PersonaSkillDefault_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PersonaVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("activation" IN ('always', 'available', 'manual', 'off'))
);

-- CreateTable
CREATE TABLE "PersonaDefault" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scope" TEXT NOT NULL,
    "ownerId" TEXT,
    "personaId" TEXT NOT NULL,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PersonaDefault_personaId_fkey" FOREIGN KEY ("personaId") REFERENCES "Persona" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK ("scope" IN ('built-in', 'user')),
    CHECK (("scope" = 'built-in' AND "ownerId" IS NULL) OR ("scope" = 'user' AND "ownerId" IS NOT NULL))
);

-- CreateTable
CREATE TABLE "PersonaMediaAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sha256" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "thumbWidth" INTEGER NOT NULL,
    "thumbHeight" INTEGER NOT NULL,
    "thumbBytes" INTEGER NOT NULL,
    "thumbContentType" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ("kind" IN ('avatar', 'tag')),
    CHECK (length("sha256") = 64)
);

-- CreateIndex
CREATE INDEX "Conversation_personaId_idx" ON "Conversation"("personaId");

-- CreateIndex
CREATE INDEX "Message_conversationId_idx" ON "Message"("conversationId");

-- CreateIndex
CREATE INDEX "Message_conversationId_parentId_idx" ON "Message"("conversationId", "parentId");

-- CreateIndex
CREATE INDEX "Message_createdAt_idx" ON "Message"("createdAt");

-- CreateIndex
CREATE INDEX "AiCall_createdAt_idx" ON "AiCall"("createdAt");

-- CreateIndex
CREATE INDEX "AiCall_messageId_idx" ON "AiCall"("messageId");

-- CreateIndex
CREATE INDEX "AiCall_conversationId_idx" ON "AiCall"("conversationId");

-- CreateIndex
CREATE INDEX "ToolCall_conversationId_idx" ON "ToolCall"("conversationId");

-- CreateIndex
CREATE INDEX "ToolCall_tool_idx" ON "ToolCall"("tool");

-- CreateIndex
CREATE INDEX "ClipboardEntry_createdAt_idx" ON "ClipboardEntry"("createdAt");

-- CreateIndex
CREATE INDEX "FileSnapshot_createdAt_idx" ON "FileSnapshot"("createdAt");

-- CreateIndex
CREATE INDEX "FileSnapshot_path_idx" ON "FileSnapshot"("path");

-- CreateIndex
CREATE INDEX "ToolResult_conversationId_idx" ON "ToolResult"("conversationId");

-- CreateIndex
CREATE INDEX "ToolResult_createdAt_idx" ON "ToolResult"("createdAt");

-- CreateIndex
CREATE INDEX "Memory_updatedAt_idx" ON "Memory"("updatedAt");

-- CreateIndex
CREATE INDEX "GraphNodeRun_flow_createdAt_idx" ON "GraphNodeRun"("flow", "createdAt");

-- CreateIndex
CREATE INDEX "GraphNodeRun_threadId_idx" ON "GraphNodeRun"("threadId");

-- CreateIndex
CREATE INDEX "CommandInvocation_commandId_idx" ON "CommandInvocation"("commandId");

-- CreateIndex
CREATE INDEX "CommandInvocation_createdAt_idx" ON "CommandInvocation"("createdAt");

-- CreateIndex
CREATE INDEX "Schedule_enabled_idx" ON "Schedule"("enabled");

-- CreateIndex
CREATE INDEX "DocChunk_root_idx" ON "DocChunk"("root");

-- CreateIndex
CREATE UNIQUE INDEX "DocChunk_path_chunkIndex_key" ON "DocChunk"("path", "chunkIndex");

-- CreateIndex
CREATE INDEX "MiniAppRun_packId_updatedAt_idx" ON "MiniAppRun"("packId", "updatedAt");

-- CreateIndex
CREATE INDEX "MiniAppRunItem_runId_idx" ON "MiniAppRunItem"("runId");

-- CreateIndex
CREATE INDEX "MiniAppRunItem_packId_packVersion_configHash_engineId_fingerprint_idx" ON "MiniAppRunItem"("packId", "packVersion", "configHash", "engineId", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "MiniAppFeedback_packId_rootPath_relPath_key" ON "MiniAppFeedback"("packId", "rootPath", "relPath");

-- CreateIndex
CREATE INDEX "MiniAppProposal_packId_updatedAt_idx" ON "MiniAppProposal"("packId", "updatedAt");

-- CreateIndex
CREATE INDEX "MiniAppQuarantine_packId_movedAt_idx" ON "MiniAppQuarantine"("packId", "movedAt");

-- CreateIndex
CREATE INDEX "MiniAppQuarantine_runId_idx" ON "MiniAppQuarantine"("runId");

-- CreateIndex
CREATE INDEX "MiniAppWindow_packId_updatedAt_idx" ON "MiniAppWindow"("packId", "updatedAt");

-- CreateIndex
CREATE INDEX "MiniAppSandboxRun_packId_updatedAt_idx" ON "MiniAppSandboxRun"("packId", "updatedAt");

-- CreateIndex
CREATE INDEX "MiniAppSandboxCall_packId_createdAt_idx" ON "MiniAppSandboxCall"("packId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Embedding_kind_refId_model_key" ON "Embedding"("kind", "refId", "model");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");

-- CreateIndex
CREATE INDEX "Notification_createdAt_idx" ON "Notification"("createdAt");

-- CreateIndex
CREATE INDEX "Automation_enabled_idx" ON "Automation"("enabled");

-- CreateIndex
CREATE INDEX "ConnectorAudit_accountId_idx" ON "ConnectorAudit"("accountId");

-- CreateIndex
CREATE INDEX "ConnectorAudit_createdAt_idx" ON "ConnectorAudit"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Persona_seedKey_key" ON "Persona"("seedKey");

-- CreateIndex
CREATE UNIQUE INDEX "Persona_importedFromConversationId_key" ON "Persona"("importedFromConversationId");

-- CreateIndex
CREATE INDEX "Persona_scope_status_idx" ON "Persona"("scope", "status");

-- CreateIndex
CREATE INDEX "Persona_ownerId_status_idx" ON "Persona"("ownerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PersonaVersion_personaId_version_key" ON "PersonaVersion"("personaId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "PersonaLocale_versionId_locale_revision_key" ON "PersonaLocale"("versionId", "locale", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "PersonaToolRule_versionId_toolKey_key" ON "PersonaToolRule"("versionId", "toolKey");

-- CreateIndex
CREATE UNIQUE INDEX "PersonaSkillDefault_versionId_skillKey_key" ON "PersonaSkillDefault"("versionId", "skillKey");

-- CreateIndex
CREATE UNIQUE INDEX "PersonaMediaAsset_sha256_kind_key" ON "PersonaMediaAsset"("sha256", "kind");

-- CreateIndex
CREATE INDEX "PersonaMediaAsset_kind_createdAt_idx" ON "PersonaMediaAsset"("kind", "createdAt");

-- Plan 87d: partial uniques (Prisma @@unique cannot express the scope filter).
-- SQLite allows multiple NULLs in a unique index, so seedKey/legacySource...
-- already use their generated @unique indexes as partial uniques.
CREATE UNIQUE INDEX "Persona_scoped_builtin_key_key" ON "Persona"("key") WHERE "scope" = 'built-in' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Persona_scoped_user_key_key" ON "Persona"("ownerId", "key") WHERE "scope" = 'user' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Persona_scoped_builtin_name_key" ON "Persona"("nameNormalized") WHERE "scope" = 'built-in' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "Persona_scoped_user_name_key" ON "Persona"("ownerId", "nameNormalized") WHERE "scope" = 'user' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "PersonaDefault_builtin_scope_key" ON "PersonaDefault"("scope") WHERE "scope" = 'built-in';
CREATE UNIQUE INDEX "PersonaDefault_user_owner_key" ON "PersonaDefault"("ownerId") WHERE "scope" = 'user';
