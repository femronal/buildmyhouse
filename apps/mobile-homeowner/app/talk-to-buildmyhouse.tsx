import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AttachSheet,
  ChatBubble,
  ChatComposer,
  ChatFile,
  ChatHeader,
  ChatPhoto,
  ChatScreen,
  ChatSystem,
  clockLabel,
} from '@buildmyhouse/shared-ui/src/job-chat/chat-chrome';
import { projectChatService } from '@/services/projectChatService';
import { getBackendAssetUrl } from '@/lib/image';
import { friendlyUploadError } from '@/lib/upload-rules';
import { pickProjectChatAttachment } from '@/lib/project-chat-attach';
import { projectChatHref } from '@/lib/project-open';
import { leaveScreen } from '@/lib/leave-screen';
import { chatBackHref } from '@/lib/home-chips';
import { useAllProjects } from '@/hooks';
import { useChatPresence } from '@buildmyhouse/shared-ui/src/job-chat/useChatPresence';
import { chatPresenceAdapters } from '@/lib/chat-presence';

export default function TalkToBuildMyHouseScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const projectId = String(params.projectId || '');
  const contractorId = typeof params.contractorId === 'string' ? params.contractorId : '';
  const from = typeof params.from === 'string' ? params.from : '';
  const general = !projectId;
  const [tab, setTab] = useState<'talk' | 'disputes'>('talk');
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState(false);
  const [notice, setNotice] = useState('');
  const queryClient = useQueryClient();
  const { data: projects = [] } = useAllProjects();
  const talkQuery = useQuery({
    queryKey: ['talk', general ? 'general' : projectId],
    queryFn: () => (general ? projectChatService.generalTalk() : projectChatService.talk(projectId)),
    refetchInterval: 4000,
  });
  const inboxUnread = useQuery({
    queryKey: ['inbox'],
    queryFn: async () => {
      const { api } = await import('@/lib/api');
      return api.get('/inbox') as Promise<{ items: Array<{ type: string; href: string; unread: number; subtitle: string }> }>;
    },
  });
  const { data: disputes = [] } = useQuery({
    queryKey: ['stage-disputes', projectId],
    queryFn: () => projectChatService.stageDisputes(projectId),
    enabled: !!projectId,
  });

  const talkMessageCount = talkQuery.data?.messages?.length || 0;
  useChatPresence(talkQuery.data?.conversationId, Boolean(talkQuery.data?.conversationId), chatPresenceAdapters());

  useEffect(() => {
    const mark = general ? projectChatService.markGeneralTalkRead() : projectChatService.markTalkRead(projectId);
    void mark.then(() => queryClient.invalidateQueries({ queryKey: ['inbox'] })).catch(() => undefined);
  }, [general, projectId, queryClient, talkMessageCount]);

  const send = useMutation({
    mutationFn: (content: string) => (general ? projectChatService.sendGeneralTalk(content) : projectChatService.sendTalk(projectId, content)),
    onSuccess: () => {
      setText('');
      queryClient.invalidateQueries({ queryKey: ['talk', general ? 'general' : projectId] });
    },
  });

  const sendAttachment = async (kind: 'image' | 'video' | 'file') => {
    setSheet(false);
    setNotice('');
    try {
      const uploaded = await pickProjectChatAttachment(kind);
      if (!uploaded) return;
      if (general) await projectChatService.sendGeneralTalk(uploaded.url, uploaded.type);
      else await projectChatService.sendTalk(projectId, uploaded.url, uploaded.type);
      queryClient.invalidateQueries({ queryKey: ['talk', general ? 'general' : projectId] });
    } catch (error) {
      setNotice(friendlyUploadError(error));
    }
  };

  const askAdd = useMutation({
    mutationFn: () => projectChatService.askAddContractor(projectId, 'Add a contractor'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['talk', projectId] }),
  });

  const data = talkQuery.data;
  const messages = data?.messages || [];
  const switcher = useMemo(() => {
    const unreadFor = (href: string) => (inboxUnread.data?.items || []).find((item) => item.href === href)?.unread || 0;
    return [
      { id: 'general', label: 'General', href: '/talk-to-buildmyhouse', unread: unreadFor('/talk-to-buildmyhouse') },
      ...(projects as any[]).map((project) => ({
        id: project.id,
        label: project.name || 'Project',
        href: `/talk-to-buildmyhouse?projectId=${encodeURIComponent(project.id)}`,
        unread: unreadFor(`/talk-to-buildmyhouse?projectId=${encodeURIComponent(project.id)}`),
      })),
    ];
  }, [projects, inboxUnread.data]);

  const backFallback = general
    ? chatBackHref(from, '/(tabs)/chats')
    : chatBackHref(from, projectChatHref(projectId, contractorId || undefined));

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ChatScreen>
        <ChatHeader
          paddingTop={Math.max(insets.top, 12)}
          name="Talk to BuildMyHouse"
          role="Only you and BuildMyHouse"
          onBack={() => leaveScreen(router, backFallback)}
        />
        {switcher.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, maxHeight: 56 }}
            contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 8, alignItems: 'center' }}
          >
            {switcher.map((item) => {
              const active = general ? item.id === 'general' : item.id === projectId;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => router.replace((from ? `${item.href}${item.href.includes('?') ? '&' : '?'}from=${from}` : item.href) as never)}
                  style={{
                    borderRadius: 999,
                    paddingHorizontal: 14,
                    height: 36,
                    justifyContent: 'center',
                    backgroundColor: active ? '#111' : '#f3f4f6',
                    flexDirection: 'row',
                    gap: 6,
                    alignItems: 'center',
                    alignSelf: 'flex-start',
                    flexGrow: 0,
                    flexShrink: 0,
                  }}
                >
                  <Text style={{ color: active ? '#fff' : '#111', fontFamily: 'Poppins_600SemiBold' }}>{item.label}</Text>
                  {item.unread > 0 ? (
                    <View style={{ minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#C6F432', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                      <Text style={{ color: '#111', fontSize: 11, fontFamily: 'Poppins_700Bold' }}>{item.unread > 99 ? '99+' : item.unread}</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        {!general ? (
          <View style={{ flexDirection: 'row', flexGrow: 0, paddingHorizontal: 12, paddingBottom: 10, gap: 8 }}>
            <Pressable onPress={() => setTab('talk')} style={{ borderRadius: 999, paddingHorizontal: 14, height: 36, justifyContent: 'center', backgroundColor: tab === 'talk' ? '#111' : '#f3f4f6' }}>
              <Text style={{ color: tab === 'talk' ? '#fff' : '#111', fontFamily: 'Poppins_600SemiBold' }}>Chat with BuildMyHouse</Text>
            </Pressable>
            <Pressable onPress={() => setTab('disputes')} style={{ borderRadius: 999, paddingHorizontal: 14, height: 36, justifyContent: 'center', backgroundColor: tab === 'disputes' ? '#111' : '#f3f4f6' }}>
              <Text style={{ color: tab === 'disputes' ? '#fff' : '#111', fontFamily: 'Poppins_600SemiBold' }}>Stage disputes</Text>
            </Pressable>
          </View>
        ) : null}
        {!general && tab === 'disputes' ? (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 10 }}>
            {(disputes as any[]).length === 0 ? (
              <ChatSystem text="No stage disputes on this project." />
            ) : (disputes as any[]).map((dispute) => (
              <View key={dispute.id} style={{ borderWidth: 1, borderColor: '#eee', borderRadius: 16, padding: 14 }}>
                <Text style={{ fontFamily: 'Poppins_700Bold', color: '#111' }}>{dispute.stage?.name || 'Stage'}</Text>
                <Text style={{ fontFamily: 'Poppins_400Regular', color: '#525252', marginTop: 4 }}>{dispute.status}</Text>
              </View>
            ))}
          </ScrollView>
        ) : (
          <>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 10 }}>
              {talkQuery.isLoading ? <ActivityIndicator color="#111" /> : null}
              <View style={{ borderWidth: 1, borderColor: '#eee', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#C6F432' }} />
                  <Text style={{ fontSize: 11, fontFamily: 'Poppins_700Bold', letterSpacing: 0.6 }}>BUILDMYHOUSE</Text>
                </View>
                <Text style={{ fontSize: 16, fontFamily: 'Poppins_700Bold', color: '#111', lineHeight: 22 }}>
                  Ask BuildMyHouse a question, get help with your project, or ask us to mediate.
                </Text>
              </View>
              {messages.map((msg: any) => {
                const mine = msg.senderId === data?.person?.id;
                if (msg.type === 'system') return <ChatSystem key={msg.id} text={msg.content} />;
                if (msg.type === 'image') return <ChatPhoto key={msg.id} uri={getBackendAssetUrl(msg.content)} mine={mine} />;
                if (msg.type === 'file' || msg.type === 'video') {
                  return <ChatFile key={msg.id} mine={mine} label={msg.type === 'video' || msg.content.includes('video') || msg.content.endsWith('.mp4') ? 'Open video' : 'Open document'} onPress={() => Linking.openURL(getBackendAssetUrl(msg.content))} />;
                }
                return <ChatBubble key={msg.id} mine={mine} text={msg.content} time={clockLabel(msg.createdAt)} />;
              })}
              {!general ? (
                <Pressable onPress={() => askAdd.mutate()} style={{ borderWidth: 1, borderColor: '#eee', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14 }}>
                  <Text style={{ fontFamily: 'Poppins_700Bold', color: '#111' }}>Add a contractor</Text>
                  <Text style={{ fontFamily: 'Poppins_400Regular', color: '#525252', marginTop: 4 }}>Ask BuildMyHouse to add someone such as a lawyer, architect, or surveyor.</Text>
                </Pressable>
              ) : null}
            </ScrollView>
            {notice ? <Text style={{ color: '#a32d2d', paddingHorizontal: 12, fontFamily: 'Poppins_400Regular' }}>{notice}</Text> : null}
            <ChatComposer
              value={text}
              onChange={setText}
              onSend={() => { if (text.trim()) send.mutate(text.trim()); }}
              onAttach={() => setSheet(true)}
              sending={send.isPending}
            />
          </>
        )}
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
