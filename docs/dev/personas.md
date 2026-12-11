# Personas (plan 87d)

Desktop personas are local, versioned prompt overlays. They narrow tone,
role and behavior and can narrow the native tool set; they never grant a
tool, a model, a provider or a secret.

## Runtime path (T2)

`TurnManager` resolves a persona once per turn and freezes the snapshot:

1. pinned `Conversation.personaId`, else
2. the user default (`PersonaDefault` scope `user`, or
   `config.personas.defaultPersonaId`), else
3. the built-in default (`desktop-general`).

A conversation with free-text `metadata.systemPrompt` and no pin stays on the
existing prompt path until T3 imports it into a persona. The flag
`config.personas.enabled` defaults off; off is byte-identical to the previous
prompt composition and reads `metadata.systemPrompt` exactly as before.

## Composition

`src/main/ai/personas/compose.ts` builds **one** system message in this order:

```
BASE (clock + AGENT_GUIDANCE + tool surface + memory/recall guidance)
  ⊕ PROVIDER_PROMPT
  ⊕ APP_SKILL_AND_DIRECTIVES
  ⊕ PERSONA_OVERLAY (+ safety line)
  ⊕ ALWAYS_SKILLS
  ⊕ LANGUAGE_BLOCK
  ⊕ RUNTIME(memory)
```

The persona block says it applies only to tone/role/behavior and never
overrides the trust boundary, tool-result handling, file confinement or
approval rules. A proper-subset tool surface adds a generated honesty line.
The agent path and the non-agent stream path both use this composer.

## Rendering

Only the vendored restricted `{{variable}}` renderer is used
(`src/main/ai/personas/render.ts`, corpus at `contracts/personas/corpus.json`).
Caps: 8 KiB template, 16 KiB rendered, 100 substitutions. Unknown variables and
unsafe syntax are rejected at save; a render-time failure falls back to the
same persona's last published version, then the code base prompt — never an
empty prompt and never another persona.

## Tools

`NativeToolDefinition` carries `internal`, `personaSelectable`, `alwaysOn` and
`defaultEnabled` (defaults: false/true/false/true, so every existing native
chat tool is selectable and on). `resolvePersonaTools` is a deterministic
filter over the native registry; `ToolPolicyEngine` remains authoritative for
the kill switch, grants, risk and approvals. The frozen bound set is re-checked
at `ToolRegistry.buildTools`, `executeDirect` and the runner `toolFilter`.
MCP/command tools are not persona-selectable in v1.

## Attribution

Each turn records `personaId`, `personaVersionId`, `personaLocale`,
`personaName`, `promptHash`, `boundToolKeys` and `toolPolicyHash` in
`Message.metadata.persona`; the `AiCall` ledger carries the same ids/hashes
plus the resolved model. No prompt text is stored in either. Selection,
denial and fallback emit a bounded `[personas]` log line with ids/reasons only.

## Tests

- `tests/persona-render.test.ts` — corpus parity, malicious templates
- `tests/persona-service.test.ts` — resolution chain, locale/last-good
- `tests/persona-composition.test.ts` — order, one message, flag-off identity
- `tests/persona-tools.test.ts` — resolver truth table, three re-checks
- `tests/persona-lifecycle.test.ts` — archive/tombstone/cache
- `tests/persona-legacy-migration.test.ts` — T2 no-op import behaviour
- `tests/persona-switch.test.ts` — turn integration and attribution
