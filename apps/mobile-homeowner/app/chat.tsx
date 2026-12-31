import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AttachSheet,
  ChatBubble,
  ChatComposer,
  ChatFile,
  ChatHeader,
  ChatPhoto,
  ChatScreen,
  ChatSystem,
  ContactBlock,
  ContractorSwitcher,
  DashboardIconButton,
  ItemCard,
  ItemDetailSheet,
  cardFromChatMessage,
  LocationCard,
  LocationShareSheet,
  NextStepCard,
  ScopeCard,
  TalkIconButton,
  clockLabel,
  dayLabel,
  scopeHasContent,
} from '@buildmyhouse/shared-ui/src/job-chat/chat-chrome';
import { chatService, Message } from '@/services/chatService';
import { projectChatService } from '@/services/projectChatService';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useProject } from '@/hooks/useProject';
import { getBackendAssetUrl } from '@/lib/image';
import { friendlyUploadError } from '@/lib/upload-rules';
import { pickProjectChatAttachment } from '@/lib/project-chat-attach';
import { projectChatHref, projectDashboardHref, projectGroupChatHref, talkToBuildMyHouseHref } from '@/lib/project-open';
import { leaveScreen } from '@/lib/leave-screen';
import { api } from '@/lib/api';
import { chatBackHref } from '@/lib/home-chips';
import HomeownerGroupChat from '@/components/project-chat/HomeownerGroupChat';
import { useChatPresence } from '@buildmyhouse/shared-ui/src/job-chat/useChatPresence';
import { chatPresenceAdapters } from '@/lib/chat-presence';

export default function ChatScreenPage() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const projectId = params.projectId as string | undefined;
  const contractorId = params.contractorId as string | undefined;
  const groupId = typeof params.groupId === 'string' ? params.groupId : '';
  const messageId = typeof params.messageId === 'string' ? params.messageId : '';
  const chatFrom = typeof params.from === 'string' ? params.from : '';
  const chatBack = chatBackHref(chatFrom, '/(tabs)/home');
  const { data: currentUser } = useCurrentUser();
  const queryClient = useQueryClient();
  const scrollRef = useRef<ScrollView>(null);
  const cardY = useRef<Record<string, number>>({});
  const { width } = useWindowDimensions();
  const desktop = width >= 900;
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState('');
  const [sheet, setSheet] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [viewCard, setViewCard] = useState<any>(null);
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);

  const { data: project, isLoading: projectLoading } = useProject(projectId || '');
  const { data: listed, isLoading: chatsLoading } = useQuery({
    queryKey: ['contractor-chats', projectId],
    queryFn: () => projectChatService.list(projectId!),
    enabled: !!projectId,
    refetchInterval: 5000,
  });
  const chats = useMemo(() => listed?.chats || [], [listed?.chats]);
  const groups = useMemo(() => listed?.groups || [], [listed?.groups]);
  const selected = chats.find((chat: any) => chat.id === contractorId || chat.contractorUserId === contractorId) || chats[0];

  useEffect(() => {
    if (groupId) return;
    if (selected?.needsJobChat && selected?.jobChatId) {
      router.replace(`/job-chats/${selected.jobChatId}${chatFrom ? `?from=${encodeURIComponent(chatFrom)}` : ''}` as any);
      return;
    }
    if (!projectId || !selected?.id || contractorId === selected.id) return;
    router.replace(projectChatHref(projectId, selected.id) as any);
  }, [projectId, selected?.id, selected?.needsJobChat, selected?.jobChatId, contractorId, groupId, router]);

  const { data: opened, isLoading: conversationLoading, refetch: refetchOpened } = useQuery({
    queryKey: ['contractor-chat', projectId, selected?.id],
    queryFn: () => projectChatService.open(projectId!, selected.id),
    enabled: !!projectId && !!selected?.id && !groupId,
    refetchInterval: 3000,
  });

  const conversationId = opened?.conversationId || selected?.conversationId;
  useChatPresence(conversationId, Boolean(conversationId && opened && !groupId), chatPresenceAdapters());
  const messages: Message[] = opened?.messages || [];
  const name = selected?.name || (project as any)?.generalContractor?.fullName || 'Contractor';
  const picture = getBackendAssetUrl(selected?.pictureUrl || (selected?.isPrimary ? (project as any)?.generalContractor?.pictureUrl : undefined));
  const scope = opened?.scope;
  const written = scopeHasContent(scope);
  const nextStep = opened?.nextStep as { id: string; cardKey: string; label?: string; title: string; body: string; action: string; dismissLabel?: string | null; stageId?: string | null } | null;

  useEffect(() => {
    if (groupId) return;
    if (conversationId && messages.length > 0) {
      chatService.markConversationAsRead(conversationId).then(() => {
        queryClient.invalidateQueries({ queryKey: ['contractor-chats', projectId] });
      }).catch(() => undefined);
    }
  }, [conversationId, messages.length, queryClient, projectId, groupId]);

  useEffect(() => {
    if (!messages.length) return;
    if (messageId && cardY.current[messageId] != null) {
      setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, cardY.current[messageId] - 24), animated: true }), 80);
      return;
    }
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, [messages.length, messageId]);

  const sendText = async () => {
    if (!conversationId || !draft.trim() || sending) return;
    setSending(true);
    setNotice('');
    try {
      const result: any = await chatService.sendMessage(conversationId, draft.trim());
      if (result?.code === 'contact_blocked') {
        setBlocked(result.message);
        return;
      }
      setDraft('');
      setBlocked('');
      await refetchOpened();
    } catch (error: any) {
      setNotice(error?.message || 'The message was not sent.');
    } finally {
      setSending(false);
    }
  };

  const sendAttachment = async (kind: 'image' | 'video' | 'file') => {
    if (!conversationId) return;
    setSheet(false);
    setSending(true);
    setNotice('');
    try {
      const uploaded = await pickProjectChatAttachment(kind);
      if (!uploaded) return;
      await chatService.sendMessage(conversationId, uploaded.url, uploaded.type);
      await refetchOpened();
    } catch (error: any) {
      setNotice(friendlyUploadError(error));
    } finally {
      setSending(false);
    }
  };

  const sendLocation = async (content: string, payload: Record<string, unknown>) => {
    if (!conversationId) return;
    setLocationOpen(false);
    setSending(true);
    try {
      await chatService.sendMessage(conversationId, content, 'location', payload);
      await refetchOpened();
    } catch (error: any) {
      setNotice(error?.message || 'The location was not sent.');
    } finally {
      setSending(false);
    }
  };

  const approveScope = async () => {
    if (!selected?.id) return;
    await projectChatService.approveScope(selected.id);
    await refetchOpened();
    queryClient.invalidateQueries({ queryKey: ['contractor-chats', projectId] });
  };

  const askScopeChanges = async () => {
    if (!selected?.id) return;
    await projectChatService.requestScopeChanges(selected.id);
    await refetchOpened();
  };

  const openCard = (card: any) => {
    if (!card || card.removed) return;
    setViewCard(card);
  };

  const switcherChats = useMemo(() => ([
    ...chats.map((chat: any) => ({
      id: chat.id,
      name: chat.name,
      role: chat.role,
      unreadCount: chat.unreadCount,
      pictureUrl: getBackendAssetUrl(chat.pictureUrl),
    })),
    ...groups.map((group: any) => ({
      id: `group:${group.id}`,
      name: group.name,
      role: 'Group',
      unreadCount: group.unreadCount,
      kind: 'group',
    })),
  ]), [chats, groups]);
  const switcher = useMemo(() => (
    <ContractorSwitcher
      chats={switcherChats}
      selectedId={selected?.id}
      desktop={desktop}
      onSelect={(id) => {
        if (!projectId) return;
        if (id.startsWith('group:')) router.replace(projectGroupChatHref(projectId, id.slice(6)) as any);
        else router.replace(projectChatHref(projectId, id) as any);
      }}
    />
  ), [switcherChats, selected?.id, desktop, projectId, router]);

  if (projectId && groupId) {
    return <HomeownerGroupChat projectId={projectId} groupId={groupId} messageId={messageId} />;
  }

  if (projectLoading || chatsLoading || (selected?.id && conversationLoading)) {
    return (
      <View style={{ flex: 1, backgroundColor: '#fff' }}>
        <ChatHeader
          paddingTop={Math.max(insets.top, 12)}
          name="Chat"
          onBack={() => leaveScreen(router, chatBack)}
        />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color="#111" />
          <Text style={{ color: '#525252', marginTop: 12, fontFamily: 'Poppins_400Regular' }}>Loading chat...</Text>
        </View>
      </View>
    );
  }

  if (!projectId) {
    return (
      <View style={{ flex: 1, backgroundColor: '#fff' }}>
        <ChatHeader
          paddingTop={Math.max(insets.top, 12)}
          name="Chat"
          onBack={() => leaveScreen(router, chatBack)}
        />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
          <Text style={{ color: '#525252', textAlign: 'center', fontFamily: 'Poppins_400Regular' }}>Open a project to see the chat.</Text>
        </View>
      </View>
    );
  }

  let lastDay = '';

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ChatScreen>
        <ChatHeader
          paddingTop={Math.max(insets.top, 12)}
          name={name}
          role={selected?.role || 'GC'}
          pictureUrl={picture}
          onBack={() => leaveScreen(router, chatBack)}
          right={(
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TalkIconButton onPress={() => router.push(talkToBuildMyHouseHref(projectId || '', selected?.id) as any)} />
              <Pressable accessibilityRole="button" accessibilityLabel="How we contact you" onPress={() => router.push('/contact-preference' as never)} style={{ minHeight: 36, justifyContent: 'center' }}>
                <Text style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 13 }}>Contact</Text>
              </Pressable>
              {selected?.dashboardReady ? (
                <DashboardIconButton
                  progress={(project as any)?.progress}
                  onPress={() => router.push(projectDashboardHref(projectId, selected.id) as any)}
                />
              ) : null}
            </View>
          )}
        />
        {!desktop ? switcher : null}
        <View style={{ flex: 1, flexDirection: desktop ? 'row' : 'column' }}>
          {desktop ? switcher : null}
          <View style={{ flex: 1 }}>
            <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
              {messages.length === 0 ? <ChatSystem text="No messages yet. Start the conversation." /> : null}
              {messages.map((msg: any) => {
                const day = dayLabel(msg.createdAt);
                const showDay = day && day !== lastDay;
                if (showDay) lastDay = day;
                const mine = msg.senderId === currentUser?.id;
                const body = (() => {
                  if (msg.type === 'system') return <ChatSystem text={msg.content} />;
                  if (msg.type === 'image') return <ChatPhoto uri={getBackendAssetUrl(msg.content)} mine={mine} />;
                  if (msg.type === 'location') return <LocationCard payload={msg.payload} content={msg.content} mine={mine} />;
                  const card = cardFromChatMessage(msg);
                  if (card) {
                    if (card.kind === 'scope') {
                      return (
                        <ScopeCard
                          inline
                          kicker={`SCOPE FROM ${(name || 'CONTRACTOR').toUpperCase()}`}
                          title={card.title || scope?.title}
                          body={card.body || scope?.scope}
                          stages={card.stages || scope?.stages}
                          agreedVersion={Boolean(card.agreedVersion || scope?.agreedVersion)}
                          showActions={written && (card.status || scope?.status) !== 'accepted'}
                          onApprove={approveScope}
                          onChanges={askScopeChanges}
                        />
                      );
                    }
                    return (
                      <ItemCard
                        viewer="homeowner"
                        card={card}
                        resolveUrl={(url) => getBackendAssetUrl(url || '') || url || ''}
                        onView={() => openCard(card)}
                      />
                    );
                  }
                  if (msg.type === 'file') {
                    return (
                      <ChatFile
                        mine={mine}
                        label={msg.content.includes('video') || msg.content.endsWith('.mp4') ? 'Open video' : 'Open document'}
                        onPress={() => Linking.openURL(getBackendAssetUrl(msg.content))}
                      />
                    );
                  }
                  return (
                    <ChatBubble
                      mine={mine}
                      text={msg.content}
                      time={clockLabel(msg.createdAt)}
                      receipt={mine ? (msg.read ? 'Seen' : 'Sent') : undefined}
                    />
                  );
                })();
                return (
                  <View
                    key={msg.id}
                    onLayout={(event) => {
                      cardY.current[msg.id] = event.nativeEvent.layout.y;
                      if (messageId && msg.id === messageId) {
                        scrollRef.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - 24), animated: true });
                      }
                    }}
                    style={{ gap: 10 }}
                  >
                    {showDay ? <ChatSystem text={day} /> : null}
                    {body}
                  </View>
                );
              })}
            </ScrollView>
            {notice ? <Text style={{ color: '#a32d2d', paddingHorizontal: 12, paddingBottom: 6, fontFamily: 'Poppins_400Regular' }}>{notice}</Text> : null}
            {blocked ? <ContactBlock message={blocked} onEdit={() => setBlocked('')} /> : null}
            {nextStep ? (
              <NextStepCard
                label={nextStep.label}
                title={nextStep.title}
                line={nextStep.body}
                action={nextStep.action}
                dismissLabel={nextStep.dismissLabel}
                onDismiss={() => { if (projectId) void api.post(`/projects/${projectId}/next-step/${nextStep.id}`, { action: 'dismissed' }).then(() => refetchOpened()); }}
                onPress={() => {
                  if (projectId) void api.post(`/projects/${projectId}/next-step/${nextStep.id}`, { action: 'tapped' });
                  if (nextStep.cardKey === 'stage_review' && nextStep.stageId && projectId) {
                    router.push(`/stage-detail?stageId=${encodeURIComponent(nextStep.stageId)}&projectId=${encodeURIComponent(projectId)}` as any);
                  } else if (nextStep.cardKey === 'fund_next_stage' && projectId) {
                    router.push(`/dashboard?projectId=${encodeURIComponent(projectId)}` as any);
                  }
                }}
              />
            ) : null}
            <ChatComposer
              value={draft}
              onChange={setDraft}
              onSend={() => { void sendText(); }}
              onAttach={() => setSheet(true)}
              sending={sending}
              placeholder="Write a message"
            />
          </View>
        </View>
        {sheet ? (
          <AttachSheet
            onClose={() => setSheet(false)}
            onPhoto={() => { void sendAttachment('image'); }}
            onVideo={() => { void sendAttachment('video'); }}
            onLocation={() => { setSheet(false); setLocationOpen(true); }}
          />
        ) : null}
        {locationOpen ? (
          <LocationShareSheet onClose={() => setLocationOpen(false)} onSend={(content, payload) => { void sendLocation(content, payload); }} />
        ) : null}
        {viewCard ? (
          <ItemDetailSheet
            card={viewCard}
            resolveUrl={(url) => getBackendAssetUrl(url || '') || url || ''}
            onClose={() => setViewCard(null)}
            onOpenFile={(url) => { void Linking.openURL(url); }}
          />
        ) : null}
      </ChatScreen>
    </KeyboardAvoidingView>
  );
}
