import type { IpcDescriptor } from './registry';
import { IPC_REGISTRY } from './registry';

const INTRO = `# IPC surface (generated)

> Generated from \`src/shared/ipc/registry.ts\`. Do not hand-edit:
> run \`node scripts/generate-ipc.mjs\` and commit the diff
> (\`npm run verify:ipc-codegen\` fails on drift).

The preload bridge (\`src/preload/preload.generated.ts\`, exposed as
\`window.electronAPI\`) is the **only** renderer→main channel. Every
channel is a descriptor in the registry; the bridge surface, the main
registration wrapper and this document are projections of that one
source.

## Registry descriptors

\`src/shared/ipc/registry.ts\` is the single source of truth for every IPC
channel. One descriptor declares:

- \`channel\` — the exact wire name;
- \`direction\` — \`invoke\` (\`ipcMain.handle\`), \`send\` (\`ipcMain.on\`),
  or \`event\` (main→renderer push);
- \`scope\` — which windows may call it (\`all\`, \`launcher\`, \`desktop\`,
  \`settings\`, \`pack\`, \`result\`, \`overlay\`, \`live-host\`, \`hub\`,
  \`transport\`);
- \`request\` — a zod tuple parsed by the wrapper before the handler runs;
- \`response\` — the typed result;
- \`bridge\` — the generated preload method (invoke/send/on);
- \`summary\` — the generated documentation row.

\`src/main/ipc/register.ts\` owns the one registration pattern:

\`\`\`ts
register(IPC['channel'], async (event, ...args) => result);
\`\`\`

The wrapper validates args through the descriptor, enforces window scope
from the sender URL at invoke time, and uses the one typed error
vocabulary \`ipc:<code>: message\` (\`invalid_args\`, \`scope_denied\`,
\`unknown_channel\`, \`handler_error\`).

Registrars under \`src/main/ipc/\` and \`src/main/apps/ipc.ts\` contain no
\`ipcMain\` calls and no hand-rolled argument validation.
\`src/preload/preload.generated.ts\` and \`docs/dev/ipc.md\` are projections
of the registry; regenerate them with:

\`\`\`bash
node scripts/generate-ipc.mjs
\`\`\`

## Sandbox rule for the bridge

Production windows run with \`sandbox: true\` (dev does not), and a
sandboxed preload may only \`require('electron')\` — a relative import
there fails with \`module not found\`, leaving \`window.electronAPI\`
undefined and every renderer surface on its error boundary. The
generated preload therefore stays ONE self-contained file: it inlines
the channel/method/direction table and keeps validation main-side.
\`npm run verify:preload-sandbox\` checks the compiled artifact, and the
packaged \`--smoke\` run asserts the bridge exists in a real renderer.

## One pattern

1. Add a descriptor in \`src/shared/ipc/registry.ts\` (channel, direction,
   window scope, zod request tuple, response type, preload bridge,
   summary).
2. Register the handler with \`register(IPC['channel'], handler)\` from
   the domain registrar under \`src/main/ipc/\` (mini-apps:
   \`src/main/apps/ipc.ts\`).
3. The wrapper validates args through the descriptor, enforces window
   scope at invoke time and shapes errors with the one
   \`ipc:<code>: message\` vocabulary.
4. Run \`node scripts/generate-ipc.mjs\` to regenerate this document and
   the preload bridge.

\`invoke\` is \`ipcMain.handle\` (request/response); \`send\` is
\`ipcMain.on\` (fire-and-forget renderer→main); \`event\` is a
main→renderer push exposed as an \`on*\` bridge subscription.

## Local schemes

Privileged custom schemes are declared before \`app.whenReady()\` and bound to
content-addressed local readers after boot. \`speech-cache:\` serves synthesized
speech chunks to the launcher/speech HUD. \`persona-media:\` serves persona
avatar/tag blobs (\`persona-media://asset/<sha256>\` and
\`persona-media://asset/<sha256>/thumb\`) only to entries whose \`img-src\`
carries the scheme (settings + launcher); traversal, unknown assets, queries and
foreign URLs are total 404s. Persona asset IPC (\`personaMedia:upload\`,
\`personaMedia:read\`, \`personaMedia:delete\`) is settings-scoped; uploads honor
\`personas.mediaUploadEnabled\` (\`false\` → typed \`disabled\`, existing refs stay
readable).

## Registry
`;

function describeSchema(schema: unknown): string {
  const def = (schema as { _def?: { type?: string; items?: unknown[]; element?: unknown; innerType?: unknown; options?: unknown[]; keyType?: unknown; valueType?: unknown } })._def;
  const type = def?.type ?? '';
  if (type === 'tuple') {
    return `[${(def?.items ?? []).map(describeSchema).join(', ')}]`;
  }
  if (type === 'array') {
    return `${describeSchema(def?.element)}[]`;
  }
  if (type === 'optional') {
    return `${describeSchema(def?.innerType)}?`;
  }
  if (type === 'union') {
    return (def?.options ?? []).map(describeSchema).join(' | ');
  }
  if (type === 'record') {
    return `Record<${describeSchema(def?.keyType)}, ${describeSchema(def?.valueType)}>`;
  }
  const names: Record<string, string> = {
    string: 'string',
    number: 'number',
    boolean: 'boolean',
    unknown: 'unknown',
    null: 'null',
    literal: 'literal',
    object: 'object',
    any: 'any',
  };
  return names[type] ?? (type || 'unknown');
}

export function renderIpcDocs(registry: readonly IpcDescriptor[] = IPC_REGISTRY): string {
  const groups = new Map<string, IpcDescriptor[]>();
  for (const entry of registry) {
    const group = groups.get(entry.group) ?? [];
    group.push(entry);
    groups.set(entry.group, group);
  }
  const lines = [INTRO.trimEnd(), ''];
  for (const [group, entries] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`### ${group}`, '');
    lines.push('| Channel | Direction | Scope | Request | Response | Bridge | Summary |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const entry of [...entries].sort((a, b) => a.channel.localeCompare(b.channel))) {
      const scope = entry.scope.join(', ');
      const request = describeSchema(entry.request);
      const response = describeSchema(entry.response);
      const bridge = entry.bridge ? `${entry.bridge.method} (${entry.bridge.kind})` : '—';
      lines.push(`| \`${entry.channel}\` | ${entry.direction} | ${scope} | \`${request}\` | \`${response}\` | ${bridge} | ${entry.summary} |`);
    }
    lines.push('');
  }
  lines.push(`**Channels:** ${registry.length} (${registry.filter((entry) => entry.direction === 'invoke').length} invoke, ${registry.filter((entry) => entry.direction === 'send').length} send, ${registry.filter((entry) => entry.direction === 'event').length} event).`);
  lines.push('');
  return lines.join('\n');
}
