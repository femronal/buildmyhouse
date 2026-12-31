import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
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
  ChatSheet,
  ChatSystem,
  ContactBlock,
  ContractorSwitcher,
  DashboardIconButton,
  ItemCard,
  cardFromChatMessage,
  LocationCard,
  LocationShareSheet,
  NextStepCard,
  ShowMeHowSheet,
  ScopeCard,
  SheetField,
  SheetRow,
  TalkIconButton,
  clockLabel,
  dayLabel,
} from '@buildmyhouse/shared-ui/src/job-chat/chat-chrome';
import { chatService, Message } from '@/services/chatService';
import { projectChatService } from '@/services/projectChatService';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useProject } from '@/hooks/useProjects';
import { getBackendAssetUrl } from '@/lib/image';
import { friendlyUploadError } from '@/lib/upload-rules';
import { pickProjectChatAttachment } from '@/lib/project-chat-attach';
import { StageItemModal } from '@/components/stage-forms/StageItemModal';
import ContractorGroupChat from '@/components/project-chat/ContractorGroupChat';
import { useChatPresence } from '@buildmyhouse/shared-ui/src/job-chat/useChatPresence';
import { chatPresenceAdapters } from '@/lib/chat-presence';
import { leaveScreen } from '@/lib/leave-screen';
import { api } from '@/lib/api';
import { projectService } from '@/services/projectService';
import { carryHomeAction, firstParam, knownOpenAction, projectActionStillValid } from '@/lib/gc-home-links';

async function apiPost(projectId: string, cardId: string, action: string) {
  return api.post(`/projects/${projectId}/next-step/${cardId}`, { action });
}

async function markStageReady(projectId: string, stageId: string) {
  return projectService.submitStageForApproval(projectId, stageId);
}

const THEME = 'dark' as const;
const EMPTY_STAGE = { name: 'Stage 1', amount: '', duration: 'As agreed', doneWhen: 'The agreed work is finished.' };

export default function ContractorProjectChat({ projectId }: { projectId: string }) {
  const router = useRouter();
  const params = useLocalSearchParams();
  const messageId = typeof params.messageId === 'string' ? params.messageId : '';
  const groupId = typeof params.groupId === 'string' ? params.groupId : '';
  const fromHome = firstParam(params.from as string | string[] | undefined) === 'home';
  const requestedOpen = knownOpenAction(params.open as string | string[] | undefined);
  const requestedCardId = firstParam(params.cardId as string | string[] | undefined);
  const requestedStageId = firstParam(params.stageId as string | string[] | undefined);
  const handledHomeOpen = useRef(false);
  const tappedHomeCard = useRef(false);
  const nextStepY = useRef(0);
  const [sheetStageId, setSheetStageId] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const { data: currentUser } = useCurrentUser();
  const queryClient = useQueryClient();
  const scrollRef = useRef<ScrollView>(null);
  const cardY = useRef<Record<string, number>>({});
  const recorder = useRef<any>(null);
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [itemKind, setItemKind] = useState<'material' | 'team' | 'file' | null>(null);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [scopeText, setScopeText] = useState('');
  const [scopeNote, setScopeNote] = useState('');
  const [stagesDraft, setStagesDraft] = useState([{ ...EMPTY_STAGE }]);
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [howOpen, setHowOpen] = useState(false);

  const { data: project, isLoading: projectLoading } = useProject(projectId);
  const { data: listed, isLoading: chatsLoading } = useQuery({
    queryKey: ['contractor-chats', projectId, currentUser?.id],
    queryFn: () => projectChatService.list(projectId),
    enabled: !!projectId && !!currentUser?.id,
    refetchInterval: 5000,
  });
  const ownChat = (listed?.chats || [])[0];
  const groups = listed?.groups || [];

  useEffect(() => {
    if (groupId) return;
    if (ownChat?.needsJobChat && ownChat?.jobChatId) {
      router.replace(carryHomeAction(ownChat.jobChatId, {
        open: requestedOpen,
        cardId: requestedCardId,
        stageId: requestedStageId,
        from: fromHome ? 'home' : '',
      }) as any);
    }
  }, [groupId, ownChat?.needsJobChat, ownChat?.jobChatId, router, requestedOpen, requestedCardId, requestedStageId, fromHome]);
  const { data: opened, isLoading: conversationLoading, refetch } = useQuery({
    queryKey: ['contractor-chat', projectId, ownChat?.id],
    queryFn: () => projectChatService.open(projectId, ownChat.id),
    enabled: !!ownChat?.id && !groupId,
    refetchInterval: 3000,
  });

  const conversationId = opened?.conversationId || ownChat?.conversationId;
  useChatPresence(conversationId, Boolean(conversationId && opened && !groupId), chatPresenceAdapters());
  const messages: Message[] = useMemo(() => opened?.messages || [], [opened?.messages]);
  const homeownerName = (project as any)?.homeowner?.fullName || 'Homeowner';
  const picture = getBackendAssetUrl((project as any)?.homeowner?.pictureUrl);
  const scope = opened?.scope;
  const needsScope = Boolean(ownChat && (!ownChat.scopeWritten || ownChat.scopeStatus === 'changes_requested'));
  const ownStages = (opened?.stages || ownChat?.stages || (project as any)?.stages || []) as { id: string; name?: string; status?: string; order?: number }[];
  const stagesReady = ownStages.length > 0 && (ownChat?.scopeStatus === 'accepted' || Boolean(ownChat?.dashboardReady));
  const inProgress = ownStages.find((stage) => stage.status === 'in_progress');
  const nextStep = opened?.nextStep as { id: string; cardKey: string; label?: string; title: string; body: string; action: string; secondary?: string | null; showHow?: boolean; dismissLabel?: string | null; payload?: { hasPhoto?: boolean; hasVideo?: boolean } | null } | null;
  const backHref = fromHome ? '/contractor/gc-dashboard' : '/contractor/chat';

  useEffect(() => {
    if (handledHomeOpen.current || !requestedOpen) return;
    if (projectLoading || chatsLoading || (ownChat?.id && conversationLoading)) return;
    if (ownChat?.needsJobChat) return;
    handledHomeOpen.current = true;
    router.setParams({ open: '', cardId: '', stageId: '' } as any);
    const valid = projectActionStillValid({
      open: requestedOpen,
      stagesReady,
      inProgressId: inProgress?.id,
      requestedStageId: requestedStageId || null,
      needsScope,
    });
    if (requestedCardId && !tappedHomeCard.current) {
      tappedHomeCard.current = true;
      void apiPost(projectId, requestedCardId, 'tapped').catch(() => undefined);
    }
    if (!valid) {
      if (requestedStageId && inProgress?.id && requestedStageId !== inProgress.id) {
        setNotice('You can add items only to the stage in progress.');
      } else if (!stagesReady) {
        setNotice('You can add materials, team and files once the scope is approved.');
      }
      return;
    }
    if (requestedOpen === 'write_scope') {
      setScopeOpen(true);
      return;
    }
    if (requestedOpen === 'team_and_files') {
      setAttachOpen(true);
      return;
    }
    if (requestedOpen === 'add_materials') {
      setSheetStageId(requestedStageId || inProgress?.id || null);
      setItemKind('material');
      return;
    }
    if (requestedOpen === 'stage_ready') {
      const hasProof = Boolean(nextStep?.payload?.hasPhoto && nextStep?.payload?.hasVideo);
      if (hasProof) {
        setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, nextStepY.current - 24), animated: true }), 80);
        return;
      }
      setSheetStageId(requestedStageId || inProgress?.id || null);
      setItemKind('file');
    }
  }, [requestedOpen, requestedCardId, requestedStageId, projectLoading, chatsLoading, conversationLoading, ownChat?.id, ownChat?.needsJobChat, stagesReady, inProgress?.id, needsScope, nextStep?.payload?.hasPhoto, nextStep?.payload?.hasVideo, projectId, router]);

  useEffect(() => {
    if (groupId) return;
    if (conversationId && messages.length) {
      chatService.markConversationAsRead(conversationId).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: ['user-conversations'] });
    }
  }, [conversationId, messages.length, queryClient, groupId]);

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

  const sendLocation = async (content: string, payload: Record<string, unknown>) => {
    if (!conversationId) return;
    setLocationOpen(false);
    setSending(true);
    try {
      await chatService.sendMessage(conversationId, content, 'location', payload);
      await refetch();
    } catch (error: any) {
      setNotice(error?.message || 'The location was not sent.');
    } finally {
      setSending(false);
    }
  };

  const saveWrittenScope = async () => {
    if (!ownChat) return;
    const stages = stagesDraft.map((stage, index) => ({
      name: stage.name.trim() || `Stage ${index + 1}`,
      doneWhen: stage.doneWhen.trim() || 'The agreed work is finished.',
      amount: Number(stage.amount) || 0,
      duration: stage.duration.trim() || 'As agreed',
    }));
    const amount = stages.reduce((sum, stage) => sum + stage.amount, 0);
    await projectChatService.saveScope(ownChat.id, {
      title: (project as any)?.name || 'Scope',
      scope: scopeText,
      contractorAmount: amount,
      stages,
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
            if (Array.isArray(suggested?.stages) && suggested.stages.length) {
              setStagesDraft(suggested.stages.map((stage: any) => ({
                name: stage.name || 'Stage',
                amount: stage.amount != null ? String(stage.amount) : '',
                duration: stage.duration || 'As agreed',
                doneWhen: stage.doneWhen || 'The agreed work is finished.',
              })));
            } else if (suggested?.contractorAmount) {
              setStagesDraft((rows) => rows.map((row, index) => index === 0 ? { ...row, amount: String(suggested.contractorAmount) } : row));
            }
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

  const openItem = (kind: 'material' | 'team' | 'file') => {
    setAttachOpen(false);
    if (!stagesReady) {
      setNotice('You can add materials, team and files once the scope is approved.');
      return;
    }
    if (!inProgress) {
      setNotice('You can add items only to the stage in progress.');
      return;
    }
    setItemKind(kind);
  };

  const openEdit = (card: any) => {
    if (!card?.stageId || !card?.itemId) return;
    const tab = card.kind === 'team' ? 'team' : card.kind === 'file' ? 'files' : 'materials';
    router.push(`/contractor/stage-detail?stageId=${card.stageId}&projectId=${projectId}&tab=${tab}&itemId=${card.itemId}&edit=1` as any);
  };

  const rendered = useMemo(() => {
    const rows: { key: string; day?: string; node: any }[] = [];
    let lastDay = '';
    messages.forEach((msg: any) => {
      const day = dayLabel(msg.createdAt);
      if (day && day !== lastDay) {
        rows.push({ key: `day-${day}-${msg.id}`, day, node: null });
        lastDay = day;
      }
      rows.push({ key: msg.id, node: msg });
    });
    return rows;
  }, [messages]);

  const switcherChats = [
    ...(ownChat ? [{
      id: ownChat.id,
      name: homeownerName,
      role: 'Homeowner',
      unreadCount: ownChat.unreadCount,
      pictureUrl: picture,
    }] : []),
    ...groups.map((group: any) => ({
      id: `group:${group.id}`,
      name: group.name,
      role: 'Group',
      unreadCount: group.unreadCount,
      kind: 'group',
    })),
  ];

  if (groupId) {
    return <ContractorGroupChat projectId={projectId} groupId={groupId} messageId={messageId} />;
  }

  if (projectLoading || chatsLoading || (ownChat?.id && conversationLoading)) {
    return (
      <View style={{ flex: 1, backgroundColor: '#0A1628' }}>
        <ChatHeader
          theme={THEME}
          paddingTop={Math.max(insets.top, 12)}
          name="Chat"
          onBack={() => leaveScreen(router, backHref)}
        />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color="#C6F432" />
          <Text style={{ color: '#CBD5E1', marginTop: 12, fontFamily: 'Poppins_400Regular' }}>Loading chat...</Text>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#0A1628' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ChatScreen theme={THEME}>
        <ChatHeader
          theme={THEME}
          paddingTop={Math.max(insets.top, 12)}
          name={homeownerName}
          role={`Homeowner · ${(project as any)?.name || 'Project'}`}
          pictureUrl={picture}
          onBack={() => leaveScreen(router, backHref)}
          right={(
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TalkIconButton theme={THEME} onPress={() => router.push(`/contractor/talk-to-buildmyhouse?projectId=${projectId}` as any)} />
              <Pressable accessibilityRole="button" accessibilityLabel="How we contact you" onPress={() => router.push('/contact-preference' as never)} style={{ minHeight: 36, justifyContent: 'center' }}>
                <Text style={{ color: '#fff', fontFamily: 'Poppins_600SemiBold', fontSize: 13 }}>Contact</Text>
              </Pressable>
              {ownChat?.dashboardReady ? (
                <DashboardIconButton
                  theme={THEME}
                  progress={(project as any)?.progress}
                  onPress={() => router.push(`/contractor/gc-project-detail?id=${projectId}` as any)}
                />
              ) : null}
            </View>
          )}
        />
        <ContractorSwitcher
          theme={THEME}
          chats={switcherChats}
          selectedId={ownChat?.id}
          onSelect={(id) => {
            if (id.startsWith('group:')) router.replace(`/contractor/chat?projectId=${projectId}&groupId=${id.slice(6)}` as any);
          }}
        />
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
          {messages.length === 0 ? <ChatSystem theme={THEME} text="No messages yet. Start the conversation." /> : null}
          {rendered.map((row) => {
            if (row.day) return <ChatSystem key={row.key} theme={THEME} text={row.day} />;
            const msg = row.node;
            const mine = msg.senderId === currentUser?.id;
            const wrap = (node: any) => (
              <View
                key={msg.id}
                onLayout={(event) => {
                  cardY.current[msg.id] = event.nativeEvent.layout.y;
                  if (messageId && msg.id === messageId) {
                    scrollRef.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - 24), animated: true });
                  }
                }}
              >
                {node}
              </View>
            );
            if (msg.type === 'system') return wrap(<ChatSystem theme={THEME} text={msg.content} />);
            if (msg.type === 'image') return wrap(<ChatPhoto uri={getBackendAssetUrl(msg.content)} mine={mine} />);
            if (msg.type === 'location') return wrap(<LocationCard theme={THEME} payload={msg.payload} content={msg.content} mine={mine} directions />);
            const card = cardFromChatMessage(msg);
            if (card) {
              if (card.kind === 'scope') {
                return wrap(
                  <ScopeCard
                    theme={THEME}
                    inline
                    kicker="SCOPE"
                    title={card.title || scope?.title}
                    body={card.body || scope?.scope}
                    stages={card.stages || scope?.stages}
                    agreedVersion={Boolean(card.agreedVersion || scope?.agreedVersion)}
                  />,
                );
              }
              return wrap(
                <ItemCard
                  theme={THEME}
                  viewer="contractor"
                  card={card}
                  resolveUrl={(url) => getBackendAssetUrl(url || '') || url || ''}
                  onEdit={card.removed ? undefined : () => openEdit(card)}
                />,
              );
            }
            if (msg.type === 'file') {
              return wrap(
                <ChatFile
                  theme={THEME}
                  mine={mine}
                  label={msg.content.includes('video') || msg.content.endsWith('.mp4') ? 'Open video' : 'Open document'}
                  onPress={() => Linking.openURL(getBackendAssetUrl(msg.content))}
                />,
              );
            }
            return wrap(
              <ChatBubble
                theme={THEME}
                mine={mine}
                text={msg.content}
                time={clockLabel(msg.createdAt)}
                receipt={mine ? (msg.read ? 'Seen' : 'Sent') : undefined}
              />,
            );
          })}
        </ScrollView>
        {notice ? <Text style={{ color: '#FCA5A5', paddingHorizontal: 12, paddingBottom: 6, fontFamily: 'Poppins_400Regular' }}>{notice}</Text> : null}
        {blocked ? <ContactBlock message={blocked} onEdit={() => setBlocked('')} /> : null}
        {needsScope && !scopeOpen ? (
          <NextStepCard
            theme={THEME}
            title="Write the scope"
            line="Let BuildMyHouse write the quote from this chat, or write the stages yourself."
            action="Write the scope"
            onPress={() => setScopeOpen(true)}
          />
        ) : nextStep ? (
          <View onLayout={(event) => { nextStepY.current = event.nativeEvent.layout.y; }}>
          <NextStepCard
            theme={THEME}
            label={nextStep.label}
            title={nextStep.title}
            line={nextStep.body}
            action={nextStep.action}
            secondary={nextStep.secondary}
            showHow={nextStep.showHow}
            dismissLabel={nextStep.dismissLabel}
            extra={nextStep.cardKey === 'stage_ready' ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Text style={{ color: '#CBD5E1', fontFamily: 'Poppins_400Regular' }}>{nextStep.payload?.hasPhoto ? 'Photos: added' : 'Photos: none yet'}</Text>
                <Text style={{ color: '#CBD5E1', fontFamily: 'Poppins_400Regular' }}>{nextStep.payload?.hasVideo ? 'Video: added' : 'Video: none yet'}</Text>
              </View>
            ) : null}
            onDismiss={() => { void apiPost(projectId, nextStep.id, 'dismissed').then(() => refetch()); }}
            onShowHow={() => { setHowOpen(true); setAttachOpen(nextStep.cardKey === 'team_and_files'); void apiPost(projectId, nextStep.id, 'tutorial'); }}
            onSecondary={() => {
              void apiPost(projectId, nextStep.id, 'tapped');
              if (nextStep.cardKey === 'team_and_files') setItemKind('file');
            }}
            onPress={() => {
              void apiPost(projectId, nextStep.id, 'tapped');
              if (nextStep.cardKey === 'add_materials') setItemKind('material');
              else if (nextStep.cardKey === 'team_and_files') setItemKind('team');
              else if (nextStep.cardKey === 'stage_ready') {
                if (nextStep.payload?.hasPhoto && nextStep.payload?.hasVideo && inProgress) {
                  void markStageReady(projectId, inProgress.id).then(() => refetch());
                } else setItemKind('file');
              }
            }}
          />
          </View>
        ) : null}
        <ChatComposer
          theme={THEME}
          value={draft}
          onChange={setDraft}
          onSend={() => { void sendText(); }}
          onAttach={() => setAttachOpen(true)}
          sending={sending}
          placeholder="Write a message"
        />
        {attachOpen ? (
          <AttachSheet
            theme={THEME}
            onClose={() => setAttachOpen(false)}
            onPhoto={() => { void sendAttachment('image'); }}
            onVideo={() => { void sendAttachment('video'); }}
            onLocation={() => { setAttachOpen(false); setLocationOpen(true); }}
            onMaterial={stagesReady ? () => openItem('material') : undefined}
            onTeam={stagesReady ? () => openItem('team') : undefined}
            onProjectFile={stagesReady ? () => openItem('file') : undefined}
            lockedNote={stagesReady ? undefined : 'You can add materials, team and files once the scope is approved.'}
          />
        ) : null}
        {locationOpen ? (
          <LocationShareSheet theme={THEME} onClose={() => setLocationOpen(false)} onSend={(content, payload) => { void sendLocation(content, payload); }} />
        ) : null}
        {itemKind ? (
          <StageItemModal
            visible
            kind={itemKind}
            projectId={projectId}
            stages={ownStages}
            initialStageId={sheetStageId || inProgress?.id}
            showStagePicker
            onClose={() => { setItemKind(null); setSheetStageId(null); }}
            onSaved={() => {
              setItemKind(null);
              setSheetStageId(null);
              void refetch();
              queryClient.invalidateQueries({ queryKey: ['gc-projects', projectId] });
              queryClient.invalidateQueries({ queryKey: ['contractor-home-next-steps'] });
            }}
          />
        ) : null}
        {howOpen && nextStep ? (
          <ShowMeHowSheet
            theme={THEME}
            steps={nextStep.cardKey === 'team_and_files'
              ? [
                { title: 'Tap +', body: 'The menu opens over the chat.' },
                { title: 'Team member and File', body: 'Team member adds the people on this stage. File adds photos, videos or PDFs of the work.' },
                { title: 'Save it', body: 'The homeowner sees what you added for this stage.' },
              ]
              : [
                { title: 'Tap the lime button', body: 'It opens the form for this stage.' },
                { title: 'Add what the stage needs', body: 'Materials, team, files, or proof photos and a video.' },
                { title: 'Save it', body: 'The card goes away when the action is done.' },
              ]}
            lastAction="Got it"
            onClose={() => setHowOpen(false)}
            onFinish={() => {
              setHowOpen(false);
              if (nextStep.cardKey === 'add_materials') setItemKind('material');
              else if (nextStep.cardKey === 'team_and_files') setAttachOpen(true);
              else if (nextStep.cardKey === 'stage_ready') setItemKind('file');
            }}
          />
        ) : null}
        {scopeOpen && ownChat ? (
          <ChatSheet title="Write the scope" onClose={() => setScopeOpen(false)} theme={THEME}>
            <SheetRow
              theme={THEME}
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
              theme={THEME}
              title={listening ? 'Stop recording' : 'Record a voice note. BuildMyHouse will turn it into a quote.'}
              onPress={() => { void recordVoice(); }}
            />
            {scopeNote ? <Text style={{ color: '#CBD5E1', fontFamily: 'Poppins_400Regular' }}>{scopeNote}</Text> : null}
            <SheetField theme={THEME} value={scopeText} onChange={setScopeText} placeholder="Write the scope yourself" />
            {stagesDraft.map((stage, index) => (
              <View key={`stage-${index}`} style={{ gap: 8 }}>
                <Text style={{ color: '#fff', fontFamily: 'Poppins_600SemiBold' }}>Stage {index + 1}</Text>
                <SheetField theme={THEME} value={stage.name} onChange={(name) => setStagesDraft((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, name } : row))} placeholder="Stage name" />
                <SheetField theme={THEME} value={stage.duration} onChange={(duration) => setStagesDraft((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, duration } : row))} placeholder="How long" />
                <SheetField theme={THEME} value={stage.amount} onChange={(amount) => setStagesDraft((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, amount } : row))} placeholder="Your price in naira" keyboardType="numeric" />
                <SheetField theme={THEME} value={stage.doneWhen} onChange={(doneWhen) => setStagesDraft((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, doneWhen } : row))} placeholder="Finished when" />
                {stagesDraft.length > 1 ? (
                  <Pressable onPress={() => setStagesDraft((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}>
                    <Text style={{ color: '#C6F432', fontFamily: 'Poppins_600SemiBold' }}>Remove stage</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
            <Pressable onPress={() => setStagesDraft((rows) => [...rows, { name: `Stage ${rows.length + 1}`, amount: '', duration: 'As agreed', doneWhen: 'The agreed work is finished.' }])}>
              <Text style={{ color: '#C6F432', fontFamily: 'Poppins_600SemiBold' }}>Add a stage</Text>
            </Pressable>
            <Pressable onPress={() => { void saveWrittenScope(); }} style={{ backgroundColor: '#C6F432', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#0A1628', fontFamily: 'Poppins_700Bold' }}>Send scope</Text>
            </Pressable>
          </ChatSheet>
        ) : null}
      </ChatScreen>
    </KeyboardAvoidingView>
  );
}
