import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, ScrollView, Text, View, useWindowDimensions } from 'react-native';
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
  ScopeCard,
  TalkIconButton,
  clockLabel,
  scopeHasContent,
} from '@buildmyhouse/shared-ui/src/job-chat/chat-chrome';
import { chatService, Message } from '@/services/chatService';
import { projectChatService } from '@/services/projectChatService';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useProject } from '@/hooks/useProject';
import { getBackendAssetUrl } from '@/lib/image';
import { friendlyUploadError } from '@/lib/upload-rules';
import { pickProjectChatAttachment } from '@/lib/project-chat-attach';
import { projectChatHref, projectDashboardHref, talkToBuildMyHouseHref } from '@/lib/project-open';

export default function ChatScreenPage() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const projectId = params.projectId as string | undefined;
  const contractorId = params.contractorId as string | undefined;
  const { data: currentUser } = useCurrentUser();
  const queryClient = useQueryClient();
  const scrollRef = useRef<ScrollView>(null);
  const { width } = useWindowDimensions();
  const desktop = width >= 900;
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState('');
  const [sheet, setSheet] = useState(false);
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
  const selected = chats.find((chat: any) => chat.id === contractorId || chat.contractorUserId === contractorId) || chats[0];

  useEffect(() => {
    if (!projectId || !selected?.id || contractorId === selected.id) return;
    router.replace(projectChatHref(projectId, selected.id) as any);
  }, [projectId, selected?.id, contractorId, router]);

  const { data: opened, isLoading: conversationLoading, refetch: refetchOpened } = useQuery({
    queryKey: ['contractor-chat', projectId, selected?.id],
    queryFn: () => projectChatService.open(projectId!, selected.id),
    enabled: !!projectId && !!selected?.id,
    refetchInterval: 3000,
  });

  const conversationId = opened?.conversationId || selected?.conversationId;
  const messages: Message[] = opened?.messages || [];
  const name = selected?.name || (project as any)?.generalContractor?.fullName || 'Contractor';
  const picture = getBackendAssetUrl((project as any)?.generalContractor?.pictureUrl);
  const scope = opened?.scope;
  const written = scopeHasContent(scope);

  useEffect(() => {
    if (conversationId && messages.length > 0) {
      chatService.markConversationAsRead(conversationId).then(() => {
        queryClient.invalidateQueries({ queryKey: ['contractor-chats', projectId] });
      }).catch(() => undefined);
    }
  }, [conversationId, messages.length, queryClient, projectId]);

  useEffect(() => {
    if (messages.length) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, [messages.length]);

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

  const switcher = useMemo(() => (
    <ContractorSwitcher
      chats={chats}
      selectedId={selected?.id}
      desktop={desktop}
      onSelect={(id) => projectId && router.replace(projectChatHref(projectId, id) as any)}
    />
  ), [chats, selected?.id, desktop, projectId, router]);

  if (projectLoading || chatsLoading || (selected?.id && conversationLoading)) {
    return (
      <View style={{ flex: 1, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color="#111" />
        <Text style={{ color: '#525252', marginTop: 12, fontFamily: 'Poppins_400Regular' }}>Loading chat...</Text>
      </View>
    );
  }

  if (!projectId) {
    return (
      <View style={{ flex: 1, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
        <Text style={{ color: '#525252', textAlign: 'center', fontFamily: 'Poppins_400Regular' }}>Open a project to see the chat.</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ChatScreen>
        <ChatHeader
          paddingTop={Math.max(insets.top, 12)}
          name={name}
          role={selected?.role || 'GC'}
          pictureUrl={picture}
          onBack={() => (router.canGoBack() ? router.back() : router.push('/(tabs)/home'))}
          right={(
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TalkIconButton onPress={() => router.push(talkToBuildMyHouseHref(projectId) as any)} />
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
              {messages.map((msg) => {
                if (msg.type === 'system') return <ChatSystem key={msg.id} text={msg.content} />;
                const mine = msg.senderId === currentUser?.id;
                if (msg.type === 'image') return <ChatPhoto key={msg.id} uri={getBackendAssetUrl(msg.content)} mine={mine} />;
                if (msg.type === 'file') {
                  return (
                    <ChatFile
                      key={msg.id}
                      mine={mine}
                      label={msg.content.includes('video') || msg.content.endsWith('.mp4') ? 'Open video' : 'Open document'}
                      onPress={() => Linking.openURL(getBackendAssetUrl(msg.content))}
                    />
                  );
                }
                return (
                  <ChatBubble
                    key={msg.id}
                    mine={mine}
                    text={msg.content}
                    time={clockLabel(msg.createdAt)}
                    receipt={mine ? (msg.read ? 'Seen' : 'Sent') : undefined}
                  />
                );
              })}
            </ScrollView>
            {notice ? <Text style={{ color: '#a32d2d', paddingHorizontal: 12, paddingBottom: 6, fontFamily: 'Poppins_400Regular' }}>{notice}</Text> : null}
            {blocked ? <ContactBlock message={blocked} onEdit={() => setBlocked('')} /> : null}
            {written ? (
              <ScopeCard
                kicker={`SCOPE FROM ${(name || 'CONTRACTOR').toUpperCase()}`}
                title={scope?.title}
                body={scope?.scope}
                stages={scope?.stages}
                showActions={scope?.status !== 'accepted'}
                onApprove={approveScope}
                onChanges={askScopeChanges}
              />
            ) : null}
            <ChatComposer
              value={draft}
              onChange={setDraft}
              onSend={() => { void sendText(); }}
              onAttach={() => setSheet(true)}
              sending={sending}
            />
          </View>
        </View>
        {sheet ? (
          <AttachSheet
            onClose={() => setSheet(false)}
            onPhoto={() => { void sendAttachment('image'); }}
            onVideo={() => { void sendAttachment('video'); }}
            onFile={() => { void sendAttachment('file'); }}
          />
        ) : null}
      </ChatScreen>
    </KeyboardAvoidingView>
  );
}
