import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MessageRole } from '@shared/types';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', getAppPath: () => process.cwd() },
}));

const { DatabaseService } = await import('@main/services/DatabaseService');
const { ConversationService } = await import('@main/services/ConversationService');
const { MessageService } = await import('@main/services/MessageService');

let dir: string | null = null;

afterEach(async () => {
  delete process.env.DESKTOP_ASSISTANT_DATA_DIR;
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

async function freshServices(): Promise<{
  conversations: InstanceType<typeof ConversationService>;
  messages: InstanceType<typeof MessageService>;
  database: InstanceType<typeof DatabaseService>;
}> {
  dir = await mkdtemp(path.join(tmpdir(), 'da-conversation-service-'));
  process.env.DESKTOP_ASSISTANT_DATA_DIR = dir;
  const database = new DatabaseService();
  await database.initialize();
  const conversations = new ConversationService(database);
  return { conversations, messages: new MessageService(database, conversations), database };
}

async function freshService(): Promise<InstanceType<typeof ConversationService>> {
  return (await freshServices()).conversations;
}

describe('ConversationService (plan 46 S2)', () => {
  it('creates, lists and reads conversations', async () => {
    const conversations = await freshService();
    const created = await conversations.createConversation('first chat');
    expect(created.title).toBe('first chat');
    expect(created.isArchived).toBe(false);
    expect((await conversations.getAllConversations()).map((row) => row.id)).toContain(created.id);
    expect((await conversations.getConversationById(created.id))?.title).toBe('first chat');
    expect(await conversations.conversationExists(created.id)).toBe(true);
  });

  it('paginates newest-first', async () => {
    const conversations = await freshService();
    const a = await conversations.createConversation('a');
    const b = await conversations.createConversation('b');
    const c = await conversations.createConversation('c');
    const page = await conversations.getConversationsPaginated(1, 2);
    expect(page.total).toBe(3);
    expect(page.pages).toBe(2);
    expect(page.conversations.map((row) => row.id)).toEqual([c.id, b.id]);
    const secondPage = await conversations.getConversationsPaginated(2, 2);
    expect(secondPage.conversations.map((row) => row.id)).toEqual([a.id]);
  });

  it('updates the title and touches the timestamp', async () => {
    const conversations = await freshService();
    const created = await conversations.createConversation('before');
    const before = (await conversations.getConversationById(created.id))?.updatedAt;
    await conversations.updateConversation(created.id, { title: 'after' });
    const updated = await conversations.getConversationById(created.id);
    expect(updated?.title).toBe('after');
    await conversations.touchConversation(created.id);
    const touched = await conversations.getConversationById(created.id);
    expect(new Date(touched!.updatedAt).getTime()).toBeGreaterThanOrEqual(new Date(before!).getTime());
  });

  it('archives and unarchives', async () => {
    const conversations = await freshService();
    const created = await conversations.createConversation('to archive');
    const archived = await conversations.archiveConversation(created.id);
    expect(archived.isArchived).toBe(true);
    const unarchived = await conversations.unarchiveConversation(created.id);
    expect(unarchived.isArchived).toBe(false);
  });

  it('duplicates a conversation with its messages under a new id', async () => {
    const { conversations, messages } = await freshServices();
    const created = await conversations.createConversation('original');
    await messages.createMessage('q', MessageRole.USER, created.id);
    await messages.createMessage('a', MessageRole.ASSISTANT, created.id);

    const copy = await conversations.duplicateConversation(created.id);
    expect(copy.id).not.toBe(created.id);
    expect(copy.title).toBe('Copy of original');
    const tree = await messages.getMessageTree(copy.id);
    expect(tree.nodes.map((node) => node.content).sort()).toEqual(['a', 'q']);
    const reread = await conversations.getConversationById(copy.id);
    expect(reread?.messages.map((message) => message.content)).toEqual(['q', 'a']);
  });

  it('duplicates with an explicit new title', async () => {
    const { conversations } = await freshServices();
    const created = await conversations.createConversation('original');
    const copy = await conversations.duplicateConversation(created.id, 'renamed copy');
    expect(copy.title).toBe('renamed copy');
  });

  it('refuses to duplicate a missing conversation', async () => {
    const conversations = await freshService();
    await expect(conversations.duplicateConversation('nope')).rejects.toThrow('Original conversation not found');
  });

  it('exports and re-imports a conversation as JSON', async () => {
    const conversations = await freshService();
    const created = await conversations.createConversation('exported');
    const json = await conversations.exportConversation(created.id);
    const parsed = JSON.parse(json);
    expect(parsed.title).toBe('exported');
    const imported = await conversations.importConversation(json);
    expect(imported.id).not.toBe(created.id);
    expect(imported.title).toBe('exported');
  });

  it('deletes a conversation and its rows', async () => {
    const conversations = await freshService();
    const created = await conversations.createConversation('doomed');
    await conversations.deleteConversation(created.id);
    expect(await conversations.getConversationById(created.id)).toBeNull();
    expect(await conversations.getAllConversations()).toEqual([]);
  });

  it('lists lightweight summaries without message or attachment payloads', async () => {
    const { conversations, messages } = await freshServices();
    const created = await conversations.createConversation('summary');
    await messages.createMessage('hello', MessageRole.USER, created.id, [
      { type: 'image', data: 'data:image/png;base64,' + 'A'.repeat(1000) },
    ]);
    const listed = await conversations.getAllConversations();
    expect(listed[0]).toMatchObject({ id: created.id, title: 'summary', messages: [] });
  });

  it('deleteConversation cascades tool results/images, checkpoints, telemetry, refs and audit pointers', async () => {
    const { conversations, messages, database } = await freshServices();
    const db = database.getClient();
    const created = await conversations.createConversation('doomed');
    const message = await messages.createMessage('hi', MessageRole.USER, created.id);
    await mkdir(path.join(dir!, 'tool-results'), { recursive: true });
    await writeFile(path.join(dir!, 'tool-results', 'img.png'), Buffer.from('png'));
    await db.toolResult.create({
      data: {
        id: 'tr-1', conversationId: created.id, messageId: message.id, tool: 'screen_capture',
        status: 'ok', text: 'ok', imagePaths: ['img.png'],
      },
    });
    await db.checkpoint.create({
      data: { threadId: created.id, checkpointId: 'c1', checkpoint: Buffer.from('x') },
    });
    await db.checkpointWrite.create({
      data: { threadId: `${created.id}:tip`, checkpointId: 'c1', taskId: 't', idx: 0, channel: 'c' },
    });
    await db.graphNodeRun.create({
      data: { flow: 'assistant', threadId: `${created.id}:tip`, node: 'n', outcome: 'done', durationMs: 1 },
    });
    await db.schedule.create({
      data: { id: 's1', name: 'n', prompt: 'p', spec: {}, timezone: 'UTC', conversationId: created.id },
    });
    await db.memory.create({
      data: { id: 'm1', content: 'c', source: 'user', conversationId: created.id },
    });
    await db.aiCall.create({
      data: { id: 'ai1', task: 'chat', model: 'm', durationMs: 1, outcome: 'ok', conversationId: created.id },
    });
    await db.toolCall.create({
      data: {
        id: 'tc1', tool: 't', argsHash: 'h', outcome: 'ok', durationMs: 1, approvedBy: 'auto',
        conversationId: created.id, messageId: message.id,
      },
    });

    await conversations.deleteConversation(created.id);

    expect(await db.toolResult.count()).toBe(0);
    await expect(stat(path.join(dir!, 'tool-results', 'img.png'))).rejects.toThrow();
    expect(await db.checkpoint.count()).toBe(0);
    expect(await db.checkpointWrite.count()).toBe(0);
    expect(await db.graphNodeRun.count()).toBe(0);
    expect((await db.schedule.findUnique({ where: { id: 's1' } }))?.conversationId).toBeNull();
    expect((await db.memory.findUnique({ where: { id: 'm1' } }))?.conversationId).toBeNull();
    expect((await db.aiCall.findUnique({ where: { id: 'ai1' } }))?.conversationId).toBeNull();
    expect(await db.toolCall.findUnique({ where: { id: 'tc1' } })).toMatchObject({ conversationId: null, messageId: null });
  });

  it('clearAllConversations empties the table', async () => {
    const conversations = await freshService();
    await conversations.createConversation('one');
    await conversations.createConversation('two');
    await conversations.clearAllConversations();
    expect(await conversations.getAllConversations()).toEqual([]);
  });
});
