import { io, Socket } from 'socket.io-client';

const SOCKET_URL = (() => {
  const api = process.env.EXPO_PUBLIC_API_URL;
  if (api) return api.replace(/\/api\/?$/, '') || api;
  return __DEV__ ? 'http://localhost:3001' : 'https://api.buildmyhouse.app';
})();

let socket: Socket | null = null;
let socketToken = '';
const reconnectHandlers = new Set<() => void>();

/**
 * Initialize WebSocket connection with JWT authentication
 */
export const initSocket = (token: string): Socket => {
  if (socket && socketToken === token) return socket;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  socketToken = token;

  socket = io(SOCKET_URL, {
    auth: {
      token,
    },
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionAttempts: Infinity,
  });

  socket.on('connect', () => {
    if (__DEV__) console.log('✅ WebSocket connected');
    reconnectHandlers.forEach((handler) => handler());
  });

  socket.on('disconnect', () => {
    if (__DEV__) console.log('❌ WebSocket disconnected');
  });

  socket.on('error', (error) => {
    console.error('WebSocket error:', error);
  });

  socket.on('connect_error', (error) => {
    console.error('WebSocket connection error:', error);
  });

  return socket;
};

/**
 * Get current socket instance
 */
export const getSocket = (): Socket | null => {
  return socket;
};

/**
 * Disconnect socket
 */
export const disconnectSocket = (): void => {
  if (socket) {
    socket.disconnect();
    socket = null;
    socketToken = '';
  }
};

export const subscribeSocketReconnect = (handler: () => void) => {
  reconnectHandlers.add(handler);
  return () => reconnectHandlers.delete(handler);
};

export const emitChatPresence = (payload: { conversationId: string; tabId: string; visible: boolean }) => {
  if (!socket?.connected) return false;
  socket.emit('chat:presence', payload);
  return true;
};

/**
 * Join a project room to receive real-time updates
 */
export const joinProjectRoom = (projectId: string): void => {
  if (socket?.connected) {
    socket.emit('join:project', { projectId });
  }
};

/**
 * Leave a project room
 */
export const leaveProjectRoom = (projectId: string): void => {
  if (socket?.connected) {
    socket.emit('leave:project', { projectId });
  }
};

/**
 * Join a conversation room for chat
 */
export const joinConversationRoom = (conversationId: string): void => {
  if (socket?.connected) {
    socket.emit('join:conversation', { conversationId });
  }
};

/**
 * Leave a conversation room
 */
export const leaveConversationRoom = (conversationId: string): void => {
  if (socket?.connected) {
    socket.emit('leave:conversation', { conversationId });
  }
};

/**
 * Send a chat message
 */
export const sendMessage = (
  conversationId: string,
  message: { content: string; type?: 'text' | 'image' | 'file' },
): void => {
  if (socket?.connected) {
    socket.emit('message:send', {
      conversationId,
      message: {
        ...message,
        type: message.type || 'text',
      },
    });
  }
};



