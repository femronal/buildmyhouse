import { api } from '@/lib/api';
import { emitChatPresence, subscribeSocketReconnect } from '@/lib/socket';
import type { PresenceAdapters } from '@buildmyhouse/shared-ui/src/job-chat/useChatPresence';

export function chatPresenceAdapters(): PresenceAdapters {
  return {
    emitPresence: emitChatPresence,
    postPresence: (payload) => api.post('/chat-presence', payload),
    subscribeReconnect: subscribeSocketReconnect,
  };
}
