import { useEffect, useRef } from 'react';

const HEARTBEAT_MS = 30 * 1000;

export type PresenceAdapters = {
  emitPresence: (payload: { conversationId: string; tabId: string; visible: boolean }) => boolean;
  postPresence: (payload: { conversationId: string; tabId: string; visible: boolean }) => Promise<unknown>;
  subscribeReconnect: (handler: () => void) => () => void;
};

function tabId() {
  const key = 'bmh.presence.tab';
  if (typeof sessionStorage !== 'undefined') {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const created = `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;
    sessionStorage.setItem(key, created);
    return created;
  }
  return `tab-${Math.random().toString(36).slice(2)}`;
}

export function useChatPresence(conversationId: string | null | undefined, ready: boolean, adapters?: PresenceAdapters | null) {
  const adaptersRef = useRef(adapters);
  adaptersRef.current = adapters;
  const idRef = useRef('');
  if (!idRef.current) idRef.current = tabId();

  useEffect(() => {
    if (!ready || !conversationId || !adaptersRef.current) return;
    const id = idRef.current;
    let visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
    let timer: ReturnType<typeof setInterval> | null = null;

    const send = (nextVisible: boolean) => {
      const payload = { conversationId, tabId: id, visible: nextVisible };
      const current = adaptersRef.current;
      if (!current) return;
      const sent = current.emitPresence(payload);
      if (!sent) void current.postPresence(payload).catch(() => undefined);
    };

    const start = () => {
      if (timer) return;
      timer = setInterval(() => {
        if (visible) send(true);
      }, HEARTBEAT_MS);
    };
    const stop = () => {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    };

    send(visible);
    if (visible) start();

    const onVisibility = () => {
      visible = document.visibilityState !== 'hidden';
      send(visible);
      if (visible) start();
      else stop();
    };
    const onHide = () => {
      visible = false;
      send(false);
      stop();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', onHide);
    }
    const unsubscribe = adaptersRef.current.subscribeReconnect(() => {
      if (visible) send(true);
    });

    return () => {
      send(false);
      stop();
      unsubscribe();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', onHide);
      }
    };
  }, [conversationId, ready]);
}
