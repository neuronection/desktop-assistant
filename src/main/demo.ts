import { app } from 'electron';
import { rmSync } from 'fs';
import { join } from 'path';
import { PrismaClient } from 'generated/prisma/client';
import { MessageRole } from '@shared/database-types';
import type { Attachment } from '@shared/types';
import { AiTask, LLMProvider, LLMProviderType } from '@shared/types';
import { hasConfiguredProvider } from '@shared/ai/providerPresets';
import type { SearchProviderConfig } from '@shared/search';
import type { TurnMetadata } from '@shared/schema/turnMetadata';
import type { ToolClassDefaults } from '@shared/turns';

export const DEMO_FLAG = '--demo';
export const DEMO_FRESH_FLAG = '--demo-fresh';
export const DEMO_PROVIDER_ID = 'demo-local';
export const DEMO_MODEL_ID = 'demo-assistant';
export const DEMO_TTS_MODEL_ID = 'demo-speech';
export const DEMO_SEARCH_ID = 'demo-search';
export const DEMO_ASSISTANT_PORT = 8334;
export const DEMO_SEARCH_PORT = 8335;

export function isDemoLaunch(argv: readonly string[]): boolean {
  return argv.includes(DEMO_FLAG);
}

export function demoDataDir(): string {
  return join(app.getPath('userData'), 'demo');
}

export function applyDemoDataDir(argv: readonly string[] = []): string {
  const dir = demoDataDir();
  if (argv.includes(DEMO_FRESH_FLAG)) {
    rmSync(dir, { recursive: true, force: true });
    console.log(`Demo mode: fresh workspace — removed ${dir}`);
  }
  app.setPath('userData', dir);
  console.log(`Demo mode: isolated data dir ${dir} — the real workspace is never touched`);
  return dir;
}

type DemoTurn = {
  id: string;
  role: MessageRole;
  content: string;
  minutesAgo: number;
  attachments?: Attachment[];
  metadata?: TurnMetadata;
};

type DemoConversation = {
  id: string;
  title: string;
  minutesAgo: number;
  turns: DemoTurn[];
};

export const DEMO_CONVERSATIONS: DemoConversation[] = [  {
    id: 'demo-conv-welcome',
    title: 'Welcome to Desktop Assistant',
    minutesAgo: 60,
    turns: [
      {
        id: 'demo-msg-welcome-1',
        role: MessageRole.USER,
        content: 'What can you do?',
        minutesAgo: 60,
      },
      {
        id: 'demo-msg-welcome-2',
        role: MessageRole.ASSISTANT,
        content:
          'Quite a lot! I live in your system tray and come up with a global hotkey. ' +
          'I can chat about anything on your screen, answer with attachments (PDFs, ' +
          'screenshots), run tools you approve, remember things across conversations, ' +
          'and talk out loud with voice input and spoken replies.\n\n' +
          'This is a demo workspace: the conversations here are sample content, and ' +
          'nothing you do in demo mode touches your real history.',
        minutesAgo: 59,
        metadata: {
          outcome: 'ok',
          model: 'demo-reasoning',
          durationMs: 1240,
        },
      },
    ],
  },
  {
    id: 'demo-conv-tools',
    title: 'Tools and approvals',
    minutesAgo: 30,
    turns: [
      {
        id: 'demo-msg-tools-1',
        role: MessageRole.USER,
        content: 'Summarize the meeting notes in my notes folder.',
        minutesAgo: 30,
      },
      {
        id: 'demo-msg-tools-2',
        role: MessageRole.ASSISTANT,
        content:
          'I read **meeting-notes.md** and drafted a summary of the three decisions ' +
          'and the two open questions. The full draft is in the notes folder.\n\n' +
          'How tools stay safe: every call goes through the policy engine — risk ' +
          'class, granted roots and a kill switch decide whether I run, ask you ' +
          'first, or get denied. State-changing tools show an approval card by ' +
          'default, and approvals time out to a denial — never to a silent yes.',
        minutesAgo: 29,
        metadata: {
          outcome: 'ok',
          model: 'demo-reasoning',
          durationMs: 2140,
          toolCount: 2,
          steps: [
            {
              id: 'demo-step-plan',
              phase: 'thinking',
              label: 'Planning the summary',
              startedAt: 0,
              endedAt: 380,
            },
            {
              id: 'demo-step-read',
              phase: 'tool_call',
              label: 'Read meeting notes',
              toolName: 'read_file',
              startedAt: 380,
              endedAt: 820,
              summary: 'notes/meeting-notes.md',
              detail: { path: '/home/demo/notes/meeting-notes.md' },
            },
            {
              id: 'demo-step-read-result',
              phase: 'tool_result',
              label: 'read_file',
              toolName: 'read_file',
              startedAt: 820,
              endedAt: 1100,
              status: 'ok',
              response:
                '# Meeting notes — weekly sync\n\n' +
                'Decisions: (1) ship the beta on the 14th, (2) freeze the schema, ' +
                '(3) drop the old import. Open: pricing tier, docs owner.',
            },
            {
              id: 'demo-step-write',
              phase: 'tool_call',
              label: 'Write summary draft',
              toolName: 'write_file',
              startedAt: 1100,
              endedAt: 1600,
              summary: 'notes/meeting-summary.md',
              detail: { path: '/home/demo/notes/meeting-summary.md' },
            },
            {
              id: 'demo-step-write-result',
              phase: 'tool_result',
              label: 'write_file',
              toolName: 'write_file',
              startedAt: 1600,
              endedAt: 1900,
              status: 'ok',
              response: 'Wrote 1 file (2.1 KB).',
            },
          ],
          artifacts: [
            {
              kind: 'file',
              path: '/home/demo/notes/meeting-summary.md',
              name: 'meeting-summary.md',
              sizeBytes: 2140,
            },
          ],
        },
      },
    ],
  },
  {
    id: 'demo-conv-voice',
    title: 'Voice demo',
    minutesAgo: 10,
    turns: [
      {
        id: 'demo-msg-voice-1',
        role: MessageRole.USER,
        content: 'Tell me about voice mode.',
        minutesAgo: 10,
      },
      {
        id: 'demo-msg-voice-2',
        role: MessageRole.ASSISTANT,
        content:
          'Hold Control to talk, and I transcribe as you speak. Replies can be ' +
          'read aloud, and Live conversation mode keeps the mic open so you can ' +
          'interrupt me mid-sentence — just start talking.',
        minutesAgo: 9,
        metadata: {
          outcome: 'ok',
          model: 'demo-reasoning',
          durationMs: 980,
        },
      },
    ],
  },
];

type DemoPrisma = Pick<PrismaClient, 'conversation' | 'message'>;

interface DemoConfigService {
  getConfig(): {
    providers?: LLMProvider[];
    defaultProviderId?: string | null;
    defaultChatModelId?: string | null;
    taskAssignments?: Record<string, unknown>;
    search?: { providers?: SearchProviderConfig[] };
    translation?: { providers?: unknown[] };
    tools?: {
      classDefaults?: ToolClassDefaults;
    };
    personas?: {
      enabled?: boolean;
      defaultPersonaId?: string | null;
    };
  };
  updateConfig(updates: Record<string, unknown>): Promise<void>;
}

/** The scripted demo model row (served by mock-assistant.mjs). */
function demoProvider(): LLMProvider {
  return {
    id: DEMO_PROVIDER_ID,
    name: 'Demo assistant (local mock)',
    type: LLMProviderType.OPENAI,
    // Local mock credential, not a secret: the demo service ignores auth.
    apiKey: 'demo-local',
    apiKeyHint: 'demo-local',
    apiBase: `http://127.0.0.1:${DEMO_ASSISTANT_PORT}/v1`,
    timeout: 60_000,
    maxTokens: 2000,
    systemPrompt: 'You are Desktop Assistant. Keep answers short and practical.',
    availableModels: [
      {
        id: DEMO_MODEL_ID,
        name: 'Demo Assistant',
        providerType: LLMProviderType.OPENAI,
        providerId: DEMO_PROVIDER_ID,
        caps: ['text', 'tools'],
      },
      {
        id: DEMO_TTS_MODEL_ID,
        name: 'Demo Speech',
        providerType: LLMProviderType.OPENAI,
        providerId: DEMO_PROVIDER_ID,
        caps: ['tts'],
      },
    ],
    customModels: [],
    maxTokensParam: 'max_tokens',
  };
}

/**
 * Demo provisioning (family demo-tour standard): the demo workspace can
 * actually answer. A local OpenAI-compatible assistant (scripts/ui-capture/
 * mock-assistant.mjs) provides the chat model — including a scripted
 * web_search tool call — and a local SearXNG-compatible service
 * (mock-search.mjs) provides deterministic results. The translate pad
 * points at the local LibreTranslate mock. Demo-only, isolated userData,
 * and a real configured provider always wins.
 */
export async function applyDemoConfig(config: DemoConfigService): Promise<void> {
  const current = config.getConfig();
  const updates: Record<string, unknown> = {};

  if (!hasConfiguredProvider(current.providers)) {
    const provider = demoProvider();
    updates.providers = [provider];
    updates.defaultProviderId = provider.id;
    updates.defaultChatModelId = DEMO_MODEL_ID;
    updates.taskAssignments = {
      ...(current.taskAssignments ?? {}),
      [AiTask.CHAT]: DEMO_MODEL_ID,
      [AiTask.TTS]: DEMO_TTS_MODEL_ID,
    };
    console.log(`Demo config: local assistant provider provisioned (:${DEMO_ASSISTANT_PORT})`);
  }

  if ((current.search?.providers ?? []).length === 0) {
    updates.search = {
      ...(current.search ?? {}),
      providers: [
        {
          id: DEMO_SEARCH_ID,
          name: 'Demo search (local mock)',
          type: 'searxng',
          enabled: true,
          baseUrl: `http://127.0.0.1:${DEMO_SEARCH_PORT}`,
          maxResults: 5,
        },
      ],
    };
    console.log(`Demo config: local search provider provisioned (:${DEMO_SEARCH_PORT})`);
  }

  if ((current.translation?.providers ?? []).length === 0) {
    updates.translation = {
      ...(current.translation ?? {}),
      mode: 'service',
      defaultTarget: 'es',
      providers: [
        {
          id: 'demo-translate',
          name: 'Demo translate (local mock)',
          type: 'libretranslate',
          apiBase: 'http://127.0.0.1:8333',
          enabled: true,
        },
      ],
    };
    console.log('Demo config: local translate provider provisioned (:8333)');
  }

  // The demo shows the full HITL flow: state-changing tools ask every time
  // (the shipped Cautious default asks until approved; always_ask is a
  // demo-scoped config choice, the policy engine itself is untouched). The
  // smoke path relies on it.
  if (current.tools?.classDefaults?.stateChanging !== 'always_ask') {
    updates.tools = {
      ...(current.tools ?? {}),
      classDefaults: { ...(current.tools?.classDefaults ?? {}), stateChanging: 'always_ask' },
    };
    console.log('Demo config: state-changing tools ask for approval (always_ask)');
  }

  if (current.personas?.enabled !== true) {
    updates.personas = {
      enabled: true,
      defaultPersonaId: current.personas?.defaultPersonaId ?? null,
    };
    console.log('Demo config: local personas enabled');
  }

  if (Object.keys(updates).length > 0) {
    await config.updateConfig(updates);
  }
}

export async function seedDemoWorkspace(db: DemoPrisma): Promise<number> {
  let seeded = 0;
  const now = Date.now();
  for (const conv of DEMO_CONVERSATIONS) {
    const existing = await db.conversation.findUnique({ where: { id: conv.id } });
    if (existing) {
      continue;
    }
    await db.conversation.create({
      data: {
        id: conv.id,
        title: conv.title,
        createdAt: new Date(now - conv.minutesAgo * 60_000),
        updatedAt: new Date(now - conv.turns[conv.turns.length - 1].minutesAgo * 60_000),
        isArchived: false,
      },
    });
    for (const turn of conv.turns) {
      const turnAt = now - turn.minutesAgo * 60_000;
      // Turn trace steps carry absolute timestamps; the fixture defines them
      // as offsets from the turn for readability.
      const metadata = turn.metadata
        ? {
            ...turn.metadata,
            steps: turn.metadata.steps?.map((step) => ({
              ...step,
              startedAt: turnAt + step.startedAt,
              endedAt: step.endedAt == null ? undefined : turnAt + step.endedAt,
            })),
          }
        : null;
      await db.message.create({
        data: {
          id: turn.id,
          content: turn.content,
          role: turn.role,
          conversationId: conv.id,
          createdAt: new Date(turnAt),
          metadata: metadata as never,
          attachments: (turn.attachments ?? []) as never,
        },
      });
    }
    seeded += 1;
  }
  if (seeded > 0) {
    console.log(`Demo workspace seeded: ${seeded} sample conversations`);
  }
  return seeded;
}
