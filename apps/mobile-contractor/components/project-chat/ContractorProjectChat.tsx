import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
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
  ChatSheet,
  ChatSystem,
  ContactBlock,
  DashboardIconButton,
  NextStepCard,
  ScopeCard,
  SheetField,
  SheetRow,
  TalkIconButton,
  clockLabel,
  scopeHasContent,
} from '@buildmyhouse/shared-ui/src/job-chat/chat-chrome';
import { chatService, Message } from '@/services/chatService';
import { projectChatService } from '@/services/projectChatService';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useProject } from '@/hooks/useProjects';
import { getBackendAssetUrl } from '@/lib/image';
import { friendlyUploadError } from '@/lib/upload-rules';
import { pickProjectChatAttachment } from '@/lib/project-chat-attach';

export default function ContractorProjectChat({ projectId }: { projectId: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data: currentUser } = useCurrentUser();
  const queryClient = useQueryClient();
  const scrollRef = useRef<ScrollView>(null);
  const recorder = useRef<any>(null);
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [scopeText, setScopeText] = useState('');
  const [scopePrice, setScopePrice] = useState('');
  const [scopeNote, setScopeNote] = useState('');
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);

  const { data: project, isLoading: projectLoading } = useProject(projectId);
  const { data: listed, isLoading: chatsLoading } = useQuery({
    queryKey: ['contractor-chats', projectId, currentUser?.id],
    queryFn: () => projectChatService.list(projectId),
    enabled: !!projectId && !!currentUser?.id,
    refetchInterval: 5000,
  });
  const ownChat = (listed?.chats || [])[0];
  const { data: opened, isLoading: conversationLoading, refetch } = useQuery({
    queryKey: ['contractor-chat', projectId, ownChat?.id],
    queryFn: () => projectChatService.open(projectId, ownChat.id),
    enabled: !!ownChat?.id,
    refetchInterval: 3000,
  });

  const conversationId = opened?.conversationId || ownChat?.conversationId;
  const messages: Message[] = opened?.messages || [];
  const homeownerName = (project as any)?.homeowner?.fullName || 'Homeowner';
  const picture = getBackendAssetUrl((project as any)?.homeowner?.pictureUrl);
  const scope = opened?.scope;
  const written = scopeHasContent(scope);
  const needsScope = Boolean(ownChat && (!ownChat.scopeWritten || ownChat.scopeStatus === 'changes_requested'));

  useEffect(() => {
    if (conversationId && messages.length) {
      chatService.markConversationAsRead(conversationId).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: ['user-conversations'] });
    }
  }, [conversationId, messages.length, queryClient]);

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
      await refetch();
    } catch (error: any) {
      setNotice(error?.message || 'The message was not sent.');
    } finally {
      setSending(false);
    }
  };

  const sendAttachment = async (kind: 'image' | 'video' | 'file') => {
    if (!conversationId) return;
    setAttachOpen(false);
    setSending(true);
    setNotice('');
    try {
      const uploaded = await pickProjectChatAttachment(kind);
      if (!uploaded) return;
      await chatService.sendMessage(conversationId, uploaded.url, uploaded.type);
      await refetch();
    } catch (error: any) {
      setNotice(friendlyUploadError(error));
    } finally {
      setSending(false);
    }
  };

  const saveWrittenScope = async () => {
    if (!ownChat) return;
    const amount = Number(scopePrice) || 0;
    await projectChatService.saveScope(ownChat.id, {
      title: (project as any)?.name || 'Scope',
      scope: scopeText,
      contractorAmount: amount,
      stages: [{ name: 'Stage 1', doneWhen: 'The agreed work is finished.', amount, duration: 'As agreed' }],
      inspectionChoice: 'skipped',
    });
    setScopeOpen(false);
    await refetch();
    queryClient.invalidateQueries({ queryKey: ['contractor-chats', projectId] });
  };

  const recordVoice = async () => {
    const host = globalThis as any;
    if (listening && recorder.current) {
      recorder.current.stop();
      return;
    }
    if (Platform.OS === 'web' && host.MediaRecorder && host.navigator?.mediaDevices) {
      try {
        const stream = await host.navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new host.MediaRecorder(stream);
        const chunks: any[] = [];
        rec.ondataavailable = (event: { data?: { size?: number } }) => { if (event.data?.size) chunks.push(event.data); };
        rec.onstop = async () => {
          stream.getTracks().forEach((track: { stop: () => void }) => track.stop());
          setListening(false);
          const blob = new Blob(chunks, { type: rec.mimeType || 'audio/mp4' });
          if (!blob.size || !ownChat) {
            setScopeNote('The voice note was empty. Try again.');
            return;
          }
          const reader = new FileReader();
          reader.onload = async () => {
            const audioBase64 = String(reader.result || '').split(',')[1] || '';
            const suggested: any = await projectChatService.suggestScope(ownChat.id, { audioBase64, mimeType: blob.type });
            if (suggested?.questions?.length) {
              setScopeNote(suggested.questions.join(' '));
              return;
            }
            if (suggested?.scope) setScopeText(suggested.scope);
            if (suggested?.contractorAmount) setScopePrice(String(suggested.contractorAmount));
            setScopeNote(suggested?.voiceTranscript || 'Voice note added. Check the scope, then send it.');
          };
          reader.readAsDataURL(blob);
        };
        recorder.current = rec;
        rec.start();
        setListening(true);
        setScopeNote('Recording. Tap again to stop.');
      } catch {
        setScopeNote('Allow the microphone, or write the scope yourself.');
      }
      return;
    }
    setScopeNote('Record the voice note from the phone browser.');
  };

  if (projectLoading || chatsLoading || (ownChat?.id && conversationLoading)) {
    return (
      <View style={{ flex: 1, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color="#111" />
        <Text style={{ color: '#525252', marginTop: 12, fontFamily: 'Poppins_400Regular' }}>Loading chat...</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ChatScreen>
        <ChatHeader
          paddingTop={Math.max(insets.top, 12)}
          name={homeownerName}
          role="Homeowner"
          pictureUrl={picture}
          onBack={() => (router.canGoBack() ? router.back() : router.replace('/contractor/chat'))}
          right={(
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TalkIconButton onPress={() => router.push(`/contractor/talk-to-buildmyhouse?projectId=${projectId}` as any)} />
              {ownChat?.dashboardReady ? (
                <DashboardIconButton
                  progress={(project as any)?.progress}
                  onPress={() => router.push(`/contractor/gc-project-detail?id=${projectId}` as any)}
                />
              ) : null}
            </View>
          )}
        />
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
        {needsScope && !scopeOpen ? (
          <NextStepCard
            title="Write the scope"
            line="Let BuildMyHouse write the quote from this chat, or write the stages yourself."
            action="Write the scope"
            onPress={() => setScopeOpen(true)}
          />
        ) : null}
        {written ? (
          <ScopeCard
            kicker="SCOPE"
            title={scope?.title}
            body={scope?.scope}
            stages={scope?.stages}
          />
        ) : null}
        <ChatComposer
          value={draft}
          onChange={setDraft}
          onSend={() => { void sendText(); }}
          onAttach={() => setAttachOpen(true)}
          sending={sending}
        />
        {attachOpen ? (
          <AttachSheet
            onClose={() => setAttachOpen(false)}
            onPhoto={() => { void sendAttachment('image'); }}
            onVideo={() => { void sendAttachment('video'); }}
            onFile={() => { void sendAttachment('file'); }}
          />
        ) : null}
        {scopeOpen && ownChat ? (
          <ChatSheet title="Write the scope" onClose={() => setScopeOpen(false)}>
            <SheetRow
              title="Let BuildMyHouse write the quote from this chat"
              onPress={() => {
                void projectChatService.generateScope(ownChat.id).then(async () => {
                  setScopeOpen(false);
                  await refetch();
                  queryClient.invalidateQueries({ queryKey: ['contractor-chats', projectId] });
                });
              }}
            />
            <SheetRow
              title={listening ? 'Stop recording' : 'Record a voice note. BuildMyHouse will turn it into a quote.'}
              onPress={() => { void recordVoice(); }}
            />
            {scopeNote ? <Text style={{ color: '#525252', fontFamily: 'Poppins_400Regular' }}>{scopeNote}</Text> : null}
            <SheetField value={scopeText} onChange={setScopeText} placeholder="Write the scope yourself" />
            <SheetField value={scopePrice} onChange={setScopePrice} placeholder="Price in naira" keyboardType="numeric" />
            <Pressable onPress={() => { void saveWrittenScope(); }} style={{ backgroundColor: '#111', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontFamily: 'Poppins_700Bold' }}>Send scope</Text>
            </Pressable>
          </ChatSheet>
        ) : null}
      </ChatScreen>
    </KeyboardAvoidingView>
  );
}
