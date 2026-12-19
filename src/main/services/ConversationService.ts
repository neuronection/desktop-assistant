import { DatabaseService } from '@main/services/DatabaseService';
import { rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { getAppDataPath } from '@main/utils/config';
import { parseImagePathList } from '@shared/schema/imagePathList';
import { PrismaClient, Prisma } from 'generated/prisma/client';
import { Conversation, Message, stringToMessageRole } from '@shared/database-types'
import type { ConversationMetadata } from '@shared/types';
import { parseAttachmentList } from '@shared/schema/attachmentList';
import { parseConversationMetadata, validateConversationMetadata } from '@shared/schema/conversationMetadata';
import { parseTurnMetadata } from '@shared/schema/turnMetadata';
import { activePathRows, decorateBranchRows } from './messageTree';

type PrismaConversationWithMessages = import('@prisma/client').Conversation & {
    messages: import('@prisma/client').Message[];
};

export class ConversationService {
  private db: PrismaClient;

  constructor(private databaseService: DatabaseService) {
    this.db = this.databaseService.getClient();
  }

  /**
   * Create a new conversation
   */
  async createConversation(title: string, metadata?: ConversationMetadata): Promise<Conversation> {
    try {
      const conversation = await this.db.conversation.create({
        data: {
          title: title.trim() || 'New Conversation',
          createdAt: new Date(),
          updatedAt: new Date(),
          isArchived: false,
          ...(metadata ? { metadata: validateConversationMetadata(metadata) as Prisma.InputJsonValue } : {}),
        },
        include: {
          messages: {
            orderBy: {
              createdAt: 'asc'
            }
          }
        }
      });

      return this.mapConversation(conversation as PrismaConversationWithMessages);
    } catch (error) {
      console.error('Failed to create conversation:', error);
      throw new Error(`Failed to create conversation: ${error}`);
    }
  }

  /**
   * Get all conversations
   */
  async getAllConversations(): Promise<Conversation[]> {
    try {
      const conversations = await this.db.conversation.findMany({
        select: {
          id: true,
          title: true,
          createdAt: true,
          updatedAt: true,
          isArchived: true,
          metadata: true,
          activeRootId: true,
          personaId: true,
          personaLocale: true,
        },
        orderBy: {
          updatedAt: 'desc'
        }
      });

      return conversations.map((conv): Conversation => this.mapConversationSummary(conv));
    } catch (error) {
      console.error('Failed to get all conversations:', error);
      throw new Error(`Failed to get conversations: ${error}`);
    }
  }


  /**
   * Get conversations with pagination
   */
  async getConversationsPaginated(
    page: number = 1, 
    limit: number = 20
  ): Promise<{
    conversations: Conversation[];
    total: number;
    page: number;
    pages: number;
  }> {
    try {
      const skip = (page - 1) * limit;
      
      const [conversations, total] = await Promise.all([
        this.db.conversation.findMany({
          include: {
            messages: {
              orderBy: {
                createdAt: 'asc'
              }
            }
          },
          orderBy: {
            updatedAt: 'desc'
          },
          skip,
          take: limit
        }),
        this.db.conversation.count()
      ]);

      return {
        conversations: conversations.map((conv): Conversation => this.mapConversation(conv as PrismaConversationWithMessages)),
        total,
        page,
        pages: Math.ceil(total / limit)
      };
    } catch (error) {
      console.error('Failed to get paginated conversations:', error);
      throw new Error(`Failed to get paginated conversations: ${error}`);
    }
  }

  /**
   * Get conversation by ID
   */
  async getConversationById(id: string): Promise<Conversation | null> {
    try {
      const conversation = await this.db.conversation.findUnique({
        where: { id },
        include: {
          messages: {
            orderBy: {
              createdAt: 'asc'
            }
          }
        }
      });

      if (!conversation) {
        return null;
      }

      return this.mapConversation(conversation as PrismaConversationWithMessages);
    } catch (error) {
      console.error('Failed to get conversation by ID:', error);
      throw new Error(`Failed to get conversation: ${error}`);
    }
  }



  /**
   * Update conversation
   */
  async updateConversation(
    id: string, 
    data: { title?: string }
  ): Promise<Conversation> {
    try {
      const conversation = await this.db.conversation.update({
        where: { id },
        data: {
          ...data,
          updatedAt: new Date()
        },
        include: {
          messages: {
            orderBy: {
              createdAt: 'asc'
            }
          }
        }
      });

      return this.mapConversation(conversation as PrismaConversationWithMessages);
    } catch (error) {
      console.error('Failed to update conversation:', error);
      throw new Error(`Failed to update conversation: ${error}`);
    }
  }

  private async toolResultImages(where: Prisma.ToolResultWhereInput): Promise<string[]> {
    const rows = await this.db.toolResult.findMany({ where, select: { imagePaths: true } });
    return rows.flatMap((row) => parseImagePathList(row.imagePaths));
  }

  private async removeToolResultImages(names: string[]): Promise<void> {
    if (names.length === 0) {
      return;
    }
    const dir = join(getAppDataPath(), 'tool-results');
    for (const name of new Set(names)) {
      const safe = basename(name);
      if (!safe || safe !== name) {
        continue;
      }
      await rm(join(dir, safe), { force: true }).catch(() => undefined);
    }
  }

  /**
   * Delete conversation and cascade every owner-bound artifact: tool results
   * (+ image files), checkpoints, graph telemetry, schedule/memory refs and
   * audit conversation pointers (rows stay, refs are nulled).
   */
  async deleteConversation(id: string): Promise<void> {
    try {
      const threadWhere = { OR: [{ threadId: id }, { threadId: { startsWith: `${id}:` } }] };
      const messages = await this.db.message.findMany({ where: { conversationId: id }, select: { id: true } });
      const messageIds = messages.map((message) => message.id);
      const toolWhere: Prisma.ToolResultWhereInput = messageIds.length > 0
        ? { OR: [{ conversationId: id }, { messageId: { in: messageIds } }] }
        : { conversationId: id };
      const images = await this.toolResultImages(toolWhere);
      await this.db.$transaction(async (tx) => {
        await tx.toolResult.deleteMany({ where: toolWhere });
        await tx.checkpointWrite.deleteMany({ where: threadWhere });
        await tx.checkpoint.deleteMany({ where: threadWhere });
        await tx.graphNodeRun.deleteMany({ where: threadWhere });
        await tx.schedule.updateMany({ where: { conversationId: id }, data: { conversationId: null } });
        await tx.memory.updateMany({ where: { conversationId: id }, data: { conversationId: null } });
        await tx.aiCall.updateMany({ where: { conversationId: id }, data: { conversationId: null } });
        await tx.toolCall.updateMany({
          where: { OR: [{ conversationId: id }, ...(messageIds.length > 0 ? [{ messageId: { in: messageIds } }] : [])] },
          data: { conversationId: null, messageId: null },
        });
        await tx.conversation.delete({ where: { id } });
      });
      await this.removeToolResultImages(images);
    } catch (error) {
      console.error('Failed to delete conversation:', error);
      throw new Error(`Failed to delete conversation: ${error}`);
    }
  }


  /**
   * Clear all conversations and every owner-bound artifact (tool results and
   * images, checkpoints, graph telemetry, schedule/memory refs, audit refs).
   */
  async clearAllConversations(): Promise<void> {
    try {
      const images = await this.toolResultImages({});
      await this.db.$transaction(async (tx) => {
        await tx.toolResult.deleteMany();
        await tx.checkpointWrite.deleteMany();
        await tx.checkpoint.deleteMany();
        await tx.graphNodeRun.deleteMany();
        await tx.message.deleteMany();
        await tx.conversation.deleteMany();
        await tx.schedule.updateMany({ data: { conversationId: null } });
        await tx.memory.updateMany({ data: { conversationId: null } });
        await tx.aiCall.updateMany({ data: { conversationId: null } });
        await tx.toolCall.updateMany({ data: { conversationId: null, messageId: null } });
      });
      await this.removeToolResultImages(images);
    } catch (error) {
      console.error('Failed to clear all conversations:', error);
      throw new Error(`Failed to clear conversations: ${error}`);
    }
  }



  /**
   * Duplicate conversation
   */
  async duplicateConversation(id: string, newTitle?: string): Promise<Conversation> {
    try {
      const originalConv = await this.getConversationById(id);
      if (!originalConv) {
        throw new Error('Original conversation not found');
      }

      const duplicatedId = await this.db.$transaction(async (tx) => {
        const created = await tx.conversation.create({
          data: {
            title: (newTitle ?? `Copy of ${originalConv.title}`).trim() || 'New Conversation',
            createdAt: new Date(),
            updatedAt: new Date(),
            isArchived: false,
            metadata: originalConv.metadata
              ? (originalConv.metadata as unknown as Prisma.InputJsonValue)
              : undefined,
            personaId: originalConv.personaId ?? null,
            personaLocale: originalConv.personaLocale ?? null,
          },
        });

        let previousId: string | null = null;
        let firstId: string | null = null;
        for (const message of originalConv.messages ?? []) {
          const copy: { id: string } = await tx.message.create({
            data: {
              content: message.content,
              role: message.role,
              conversationId: created.id,
              createdAt: new Date(),
              parentId: previousId,
              error: message.error ?? null,
              metadata: message.metadata
                ? (message.metadata as unknown as Prisma.InputJsonValue)
                : undefined,
              attachments:
                message.attachments && message.attachments.length > 0
                  ? (message.attachments as unknown as Prisma.InputJsonValue)
                  : undefined,
            },
          });
          if (previousId) {
            await tx.message.update({ where: { id: previousId }, data: { activeChildId: copy.id } });
          } else {
            firstId = copy.id;
          }
          previousId = copy.id;
        }

        if (firstId) {
          await tx.conversation.update({
            where: { id: created.id },
            data: { activeRootId: firstId },
          });
        }
        return created.id;
      });

      return (await this.getConversationById(duplicatedId)) as Conversation;
    } catch (error) {
      console.error('Failed to duplicate conversation:', error);
      throw new Error(`Failed to duplicate conversation: ${error}`);
    }
  }

  /**
   * Update conversation timestamp (mark as recently used)
   */
  async touchConversation(id: string): Promise<void> {
    try {
      await this.db.conversation.update({
        where: { id },
        data: {
          updatedAt: new Date()
        }
      });
    } catch (error) {
      console.error('Failed to touch conversation:', error);
    }
  }

  /**
   * Get conversation title by ID
   */
  private async getConversationTitle(id: string): Promise<string> {
    try {
      const conv = await this.db.conversation.findUnique({
        where: { id },
        select: { title: true }
      });
      return conv?.title || 'Unknown';
    } catch {
      return 'Unknown';
    }
  }



  /**
   * Check if conversation exists
   */
  async conversationExists(id: string): Promise<boolean> {
    try {
      const count = await this.db.conversation.count({
        where: { id }
      });
      return count > 0;
    } catch (error) {
      console.error('Failed to check conversation existence:', error);
      return false;
    }
  }

  /**
   * Export conversation to JSON
   */
  async exportConversation(id: string): Promise<string> {
    try {
      const conversation = await this.getConversationById(id);
      if (!conversation) {
        throw new Error('Conversation not found');
      }

      return JSON.stringify(conversation, null, 2);
    } catch (error) {
      console.error('Failed to export conversation:', error);
      throw new Error(`Failed to export conversation: ${error}`);
    }
  }

  /**
   * Import conversation from JSON
   */
  async importConversation(jsonData: string): Promise<Conversation> {
    try {
      const data = JSON.parse(jsonData);
      
      // Create new conversation
      const conversation = await this.createConversation(data.title || 'Imported Conversation');
      
      // Import messages if any
      if (data.messages && Array.isArray(data.messages)) {
        for (const messageData of data.messages) {
          await this.db.message.create({
            data: {
              content: messageData.content,
              role: messageData.role,
              conversationId: conversation.id,
              createdAt: new Date(),
            }
          });
        }
      }

      return await this.getConversationById(conversation.id) as Conversation;
    } catch (error) {
      console.error('Failed to import conversation:', error);
      throw new Error(`Failed to import conversation: ${error}`);
    }
  }

  async archiveConversation(id: string): Promise<Conversation> {
    try {
      const conversation = await this.db.conversation.update({
        where: { id },
        data: {
          isArchived: true,
          updatedAt: new Date()
        },
        include: {
          messages: {
            orderBy: {
              createdAt: 'asc'
            }
          }
        }
      });

      return this.mapConversation(conversation as PrismaConversationWithMessages);
    } catch (error) {
      console.error('Failed to archive conversation:', error);
      throw new Error(`Failed to archive conversation: ${error}`);
    }
  }

  // Add unarchive method
  async unarchiveConversation(id: string): Promise<Conversation> {
    try {
      const conversation = await this.db.conversation.update({
        where: { id },
        data: {
          isArchived: false,
          updatedAt: new Date()
        },
        include: {
          messages: {
            orderBy: {
              createdAt: 'asc'
            }
          }
        }
      });

      return this.mapConversation(conversation as PrismaConversationWithMessages);
    } catch (error) {
      console.error('Failed to unarchive conversation:', error);
      throw new Error(`Failed to unarchive conversation: ${error}`);
    }

  }

  // Add method to get archived conversations
  async getArchivedConversations(): Promise<Conversation[]> {
    try {
      const conversations = await this.db.conversation.findMany({
        where: {
          isArchived: true
        },
        include: {
          messages: {
            orderBy: {
              createdAt: 'asc'
            }
          }
        },
        orderBy: {
          updatedAt: 'desc'
        }
      });

      return conversations.map((conv): Conversation => this.mapConversation(conv as PrismaConversationWithMessages));
    } catch (error) {
      console.error('Failed to get archived conversations:', error);
      throw new Error(`Failed to get archived conversations: ${error}`);
    }
  }

  async getActiveConversations(): Promise<Conversation[]> {
    try {
      const conversations = await this.db.conversation.findMany({
        where: {
          isArchived: false
        },
        include: {
          messages: {
            orderBy: {
              createdAt: 'asc'
            }
          }
        },
        orderBy: {
          updatedAt: 'desc'
        }
      });

      return conversations.map((conv): Conversation => this.mapConversation(conv as PrismaConversationWithMessages));
    } catch (error) {
      console.error('Failed to get active conversations:', error);
      throw new Error(`Failed to get active conversations: ${error}`);
    }
  }

  /**
   * Map database conversation to application type
   */
  async setConversationMetadata(id: string, metadata: ConversationMetadata): Promise<Conversation> {
    try {
      const validated = validateConversationMetadata(metadata);
      const conversation = await this.db.conversation.update({
        where: { id },
        data: {
          metadata: validated as unknown as Prisma.InputJsonValue,
          updatedAt: new Date()
        },
        include: {
          messages: {
            orderBy: {
              createdAt: 'asc'
            }
          }
        }
      });
      return this.mapConversation(conversation as PrismaConversationWithMessages);
    } catch (error) {
      console.error('Failed to set conversation metadata:', error);
      throw new Error(`Failed to set conversation metadata: ${error}`);
    }
  }

  /**
   * Plan 87d §6.1 — switching personas is a conversation write. The next turn
   * resolves the new pin; an in-flight turn keeps its frozen snapshot.
   */
  async setConversationPersona(
    id: string,
    personaId: string,
    locale: string | null = null
  ): Promise<Conversation> {
    const conversation = await this.db.conversation.update({
      where: { id },
      data: {
        personaId,
        personaLocale: locale,
        updatedAt: new Date(),
      },
      include: {
        messages: {
          orderBy: {
            createdAt: 'asc'
          }
        }
      }
    });
    return this.mapConversation(conversation as PrismaConversationWithMessages);
  }

  private mapConversationSummary(dbConversation: {
    id: string;
    title: string;
    createdAt: Date;
    updatedAt: Date;
    isArchived: boolean;
    metadata: unknown;
    activeRootId: string | null;
    personaId: string | null;
    personaLocale: string | null;
  }): Conversation {
    return {
      id: dbConversation.id,
      title: dbConversation.title,
      createdAt: dbConversation.createdAt,
      updatedAt: dbConversation.updatedAt,
      isArchived: dbConversation.isArchived,
      metadata: parseConversationMetadata(dbConversation.metadata),
      personaId: dbConversation.personaId ?? null,
      personaLocale: dbConversation.personaLocale ?? null,
      messages: [],
    };
  }

  private mapConversation(dbConversation: PrismaConversationWithMessages): Conversation {
    const rows = dbConversation.messages ?? [];
    const decoration = decorateBranchRows(rows);
    const visible = activePathRows(rows, dbConversation.activeRootId ?? null);
    return {
      id: dbConversation.id,
      title: dbConversation.title,
      createdAt: dbConversation.createdAt,
      updatedAt: dbConversation.updatedAt,
      isArchived: dbConversation.isArchived,
      metadata: parseConversationMetadata(dbConversation.metadata),
      personaId: dbConversation.personaId ?? null,
      personaLocale: dbConversation.personaLocale ?? null,
      messages: visible.map((msg): Message => ({
        id: msg.id,
        content: msg.content,
        attachments: parseAttachmentList(msg.attachments),
        error: msg.error ? msg.error : undefined,
        metadata: parseTurnMetadata(msg.metadata),
        role: stringToMessageRole(msg.role),
        conversationId: msg.conversationId,
        createdAt: msg.createdAt,
        ...(decoration.get(msg.id) ?? {}),
      })),
    };
  }
}