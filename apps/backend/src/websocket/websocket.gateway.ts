import {
  WebSocketGateway as WSGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger, Optional, UnauthorizedException } from '@nestjs/common';
import { JwtAuthService, JWTPayload } from '../auth/jwt-auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { canUseConversation } from '../chat/conversation-access';
import { groupContactsOpen, isActiveGroupMember } from '../chat/group-chat';
import { blocksSplitNumbers, contactAction, detectContact } from '../job-chat/job-chat.policy';
import { deviceSessionStillOpen } from '../verification-code/chat-code';
import { ChatPresenceService } from '../chat-reminders/chat-presence.service';

const isProduction = process.env.NODE_ENV === 'production';
const websocketAllowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const websocketLocalOrigins = ['http://localhost:3000', 'http://127.0.0.1:3000'];

@WSGateway({
  cors: {
    origin: isProduction
      ? websocketAllowedOrigins
      : [...new Set([...websocketAllowedOrigins, ...websocketLocalOrigins])],
    credentials: true,
  },
  namespace: '/',
})
export class WebSocketGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(WebSocketGateway.name);
  private readonly connectedUsers = new Map<string, Set<string>>(); // userId -> Set of socketIds
  private readonly socketUserMap = new Map<string, string>(); // socketId -> userId
  private readonly socketPayloadMap = new Map<string, JWTPayload>(); // socketId -> JWT payload

  constructor(
    private readonly jwtAuthService: JwtAuthService,
    private readonly prisma: PrismaService,
    @Optional() private readonly presence?: ChatPresenceService,
  ) {}

  async handleConnection(client: Socket) {
    this.logger.log(`Client attempting connection: ${client.id}`);

    try {
      // Extract token from handshake
      const token = this.jwtAuthService.extractTokenFromHandshake(
        client.handshake.auth,
      ) || (client.handshake.query.token as string);

      if (!token) {
        this.logger.warn(`Connection rejected: No token provided for ${client.id}`);
        client.disconnect();
        return;
      }

      // Verify JWT token
      const payload = await this.jwtAuthService.verifyToken(token);
      if (payload.sid) {
        const device = await this.prisma.jobInviteDevice.findUnique({ where: { sessionId: payload.sid } });
        const access = device ? null : await this.prisma.projectAccessDevice.findUnique({ where: { sessionId: payload.sid } });
        const session = device || access;
        if (!deviceSessionStillOpen(session, payload.sub)) {
          client.disconnect();
          return;
        }
      }
      const userId = payload.sub;

      // Store user connection
      if (!this.connectedUsers.has(userId)) {
        this.connectedUsers.set(userId, new Set());
      }
      this.connectedUsers.get(userId)?.add(client.id);
      this.socketUserMap.set(client.id, userId);
      this.socketPayloadMap.set(client.id, payload);

      // Attach user info to socket for later use
      (client as any).userId = userId;
      (client as any).userPayload = payload;

      this.logger.log(
        `User ${userId} (${payload.email}) connected with socket ${client.id}`,
      );
    } catch (error) {
      this.logger.error(
        `Connection rejected for ${client.id}: ${error.message}`,
      );
      client.emit('error', { message: 'Authentication failed' });
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    const userId = this.socketUserMap.get(client.id);
    this.logger.log(`Client disconnected: ${client.id}`);

    // Remove socket from connected users
    if (userId) {
      const socketIds = this.connectedUsers.get(userId);
      if (socketIds) {
        socketIds.delete(client.id);
        if (socketIds.size === 0) {
          this.connectedUsers.delete(userId);
        }
      }
      this.logger.log(`User ${userId} disconnected socket ${client.id}`);
    }

    // Clean up maps
    this.socketUserMap.delete(client.id);
    this.socketPayloadMap.delete(client.id);
    void this.presence?.leaveSocket(client.id).catch(() => undefined);
  }

  @SubscribeMessage('chat:presence')
  async handleChatPresence(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string; tabId: string; visible: boolean },
  ) {
    const userId = (client as any).userId as string | undefined;
    if (!userId || !this.presence) return { event: 'error', message: 'Not authenticated' };
    try {
      await this.presence.heartbeat({
        userId,
        role: (client as any).userPayload?.role,
        conversationId: data.conversationId,
        tabId: data.tabId,
        visible: Boolean(data.visible),
        socketId: client.id,
      });
      return { event: 'chat:presence', ok: true };
    } catch (error) {
      return { event: 'error', message: error instanceof Error ? error.message : 'This chat is not yours.' };
    }
  }

  // Join project room for real-time updates
  @SubscribeMessage('join:project')
  handleJoinProject(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string },
  ) {
    const userId = (client as any).userId;
    if (!userId) {
      return { event: 'error', message: 'Not authenticated' };
    }

    const room = `project:${data.projectId}`;
    client.join(room);
    this.logger.log(`User ${userId} (${client.id}) joined room ${room}`);
    return { event: 'joined:project', room, projectId: data.projectId };
  }

  // Leave project room
  @SubscribeMessage('leave:project')
  handleLeaveProject(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string },
  ) {
    const room = `project:${data.projectId}`;
    client.leave(room);
    this.logger.log(`Client ${client.id} left room ${room}`);
    return { event: 'left:project', room };
  }

  // Join conversation room for chat
  @SubscribeMessage('join:conversation')
  async handleJoinConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string },
  ) {
    const userId = (client as any).userId as string | undefined;
    if (!userId) return { event: 'error', message: 'Not authenticated' };
    const allowed = await canUseConversation(this.prisma, data.conversationId, userId, (client as any).userPayload?.role);
    if (!allowed) return { event: 'error', message: 'You are not in this chat.' };
    const room = `conversation:${data.conversationId}`;
    client.join(room);
    this.logger.log(`Client ${client.id} joined conversation ${room}`);
    return { event: 'joined:conversation', room };
  }

  // Leave conversation room
  @SubscribeMessage('leave:conversation')
  handleLeaveConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string },
  ) {
    const room = `conversation:${data.conversationId}`;
    client.leave(room);
    this.logger.log(`Client ${client.id} left conversation ${room}`);
    return { event: 'left:conversation', room };
  }

  // Send chat message
  @SubscribeMessage('message:send')
  async handleMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string; message: any },
  ) {
    const userId = (client as any).userId as string | undefined;
    if (!userId) {
      return { event: 'error', message: 'Not authenticated' };
    }
    const role = (client as any).userPayload?.role as string | undefined;
    const allowed = await canUseConversation(this.prisma, data.conversationId, userId, role);
    if (!allowed) return { event: 'error', message: 'You are not in this chat.' };
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: data.conversationId },
      select: { kind: true, projectId: true },
    });
    if (conversation?.kind === 'group') {
      if (!(await isActiveGroupMember(this.prisma, data.conversationId, userId))) {
        return { event: 'error', message: 'You are not in this chat.' };
      }
      if (data.message?.type === 'card') {
        return { event: 'error', message: 'Groups accept text, photos, videos, files and locations.' };
      }
      const content = String(data.message?.content || data.message?.text || '');
      if (content && !(await groupContactsOpen(this.prisma, { id: data.conversationId, projectId: conversation.projectId }))) {
        const recentRows = await this.prisma.message.findMany({
          where: {
            conversationId: data.conversationId,
            senderId: userId,
            type: 'text',
            createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
          },
          orderBy: { createdAt: 'asc' },
          select: { content: true },
        });
        const recent = recentRows.map((item) => item.content).join('\n');
        const split = blocksSplitNumbers(content, recentRows.map((item) => item.content));
        const contact = detectContact(content, recent);
        const action = split ? 'block' : contact ? contactAction(content, recent) : 'allow';
        if (action === 'block') return { event: 'error', message: 'Phone numbers, emails and social handles stay blocked here until every contractor in this group has their own scope funded.' };
      }
    }

    const room = `conversation:${data.conversationId}`;
    const messageWithSender = {
      ...data.message,
      senderId: userId,
      timestamp: new Date(),
    };
    this.server.to(room).emit('message:new', messageWithSender);
    this.logger.log(`User ${userId} sent message in conversation ${data.conversationId}`);
    return { event: 'message:sent', success: true };
  }

  // ========== Helper methods for emitting events ==========

  // Emit project update to all clients in project room
  emitProjectUpdate(projectId: string, update: any) {
    const room = `project:${projectId}`;
    this.server.to(room).emit('project:update', {
      projectId,
      update,
      timestamp: new Date(),
    });
    this.logger.log(`Project update emitted to room ${room}`);
  }

  // Emit stage completion notification
  emitStageCompletion(projectId: string, stage: any) {
    const room = `project:${projectId}`;
    this.server.to(room).emit('stage:completed', {
      projectId,
      stage,
      timestamp: new Date(),
    });
    this.logger.log(`Stage completion notification emitted for project ${projectId}`);
  }

  // Emit new chat message
  emitNewMessage(conversationId: string, message: any) {
    const room = `conversation:${conversationId}`;
    this.server.to(room).emit('message:new', message);
    this.logger.log(`New message emitted to conversation ${conversationId}`);
  }

  // Emit notification to specific user
  emitUserNotification(userId: string, notification: any) {
    const socketIds = this.connectedUsers.get(userId);
    if (socketIds) {
      socketIds.forEach((socketId) => {
        this.server.to(socketId).emit('notification:new', {
          ...notification,
          timestamp: new Date(),
        });
      });
      this.logger.log(`Notification sent to user ${userId}`);
    }
  }

  // Get connected users for a project (optional utility)
  getConnectedUsersForProject(projectId: string): string[] {
    // This would require tracking which users are in which project rooms
    // For now, return all connected users
    return Array.from(this.connectedUsers.keys());
  }
}
