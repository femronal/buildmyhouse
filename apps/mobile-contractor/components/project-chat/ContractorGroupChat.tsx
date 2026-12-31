import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { GroupChatRoom, GroupRemovedScreen } from '@buildmyhouse/shared-ui/src/job-chat/group-chat-room';
import { chatService } from '@/services/chatService';
import { projectChatService } from '@/services/projectChatService';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useProject } from '@/hooks/useProjects';
import { getBackendAssetUrl } from '@/lib/image';
import { friendlyUploadError } from '@/lib/upload-rules';
import { pickProjectChatAttachment } from '@/lib/project-chat-attach';
import { leaveScreen } from '@/lib/leave-screen';
import { useChatPresence } from '@buildmyhouse/shared-ui/src/job-chat/useChatPresence';
import { chatPresenceAdapters } from '@/lib/chat-presence';

const THEME = 'dark' as const;

export default function ContractorGroupChat({
  projectId,
  groupId,
  messageId,
}: {
  projectId: string;
  groupId: string;
  messageId?: string;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data: currentUser } = useCurrentUser();
  const { data: project } = useProject(projectId);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState('');
  const [sheet, setSheet] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);

  const { data: listed } = useQuery({
    queryKey: ['contractor-chats', projectId, currentUser?.id],
    queryFn: () => projectChatService.list(projectId),
    enabled: !!currentUser?.id,
    refetchInterval: 5000,
  });
  const { data: opened, isLoading, error, refetch } = useQuery({
    queryKey: ['project-group', projectId, groupId],
    queryFn: () => projectChatService.openGroup(projectId, groupId),
    refetchInterval: 3000,
  });

  const conversationId = opened?.conversationId || groupId;
  useChatPresence(opened?.conversationId, Boolean(opened?.conversationId && !opened?.removed), chatPresenceAdapters());
  const ownChat = (listed?.chats || [])[0];
  const homeownerName = (project as any)?.homeowner?.fullName || 'Homeowner';
  const switcherChats = useMemo(() => ([
    ...(ownChat ? [{
      id: ownChat.id,
      name: homeownerName,
      role: 'Homeowner',
      unreadCount: ownChat.unreadCount,
      pictureUrl: getBackendAssetUrl((project as any)?.homeowner?.pictureUrl),
    }] : []),
    ...(listed?.groups || []).map((group: any) => ({
      id: `group:${group.id}`,
      name: group.name,
      role: 'Group',
      unreadCount: group.unreadCount,
      kind: 'group',
    })),
  ]), [ownChat, listed?.groups, homeownerName, project]);

  const markRead = async () => {
    if (!conversationId) return;
    await chatService.markConversationAsRead(conversationId).catch(() => undefined);
    queryClient.invalidateQueries({ queryKey: ['contractor-chats', projectId] });
    queryClient.invalidateQueries({ queryKey: ['accepted-contractors'] });
  };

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
      await markRead();
    } catch (err: any) {
      setNotice(err?.message || 'The message was not sent.');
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
      await refetch();
    } catch (err: any) {
      setNotice(friendlyUploadError(err));
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (!opened?.conversationId || !(opened.messages || []).length) return;
    void chatService.markConversationAsRead(opened.conversationId).catch(() => undefined);
    queryClient.invalidateQueries({ queryKey: ['contractor-chats', projectId] });
    queryClient.invalidateQueries({ queryKey: ['accepted-contractors'] });
  }, [opened?.conversationId, opened?.messages, opened?.messages?.length, projectId, queryClient]);

  if (opened?.removed) {
    return (
      <GroupRemovedScreen
        theme={THEME}
        paddingTop={Math.max(insets.top, 12)}
        name={opened?.name || 'Site coordination'}
        projectName={listed?.projectName || (project as any)?.name}
        onBack={() => leaveScreen(router, '/contractor/chat')}
        onTalk={() => router.push(`/contractor/talk-to-buildmyhouse?projectId=${projectId}` as any)}
      />
    );
  }

  return (
    <GroupChatRoom
      theme={THEME}
      paddingTop={Math.max(insets.top, 12)}
      loading={isLoading}
      missing={error || (!isLoading && !opened) ? 'This group is not available.' : undefined}
      name={opened?.name || 'Group'}
      memberCount={opened?.memberCount || opened?.members?.length || 0}
      projectName={listed?.projectName || (project as any)?.name}
      members={(opened?.members || []).map((member: any) => ({ ...member, pictureUrl: getBackendAssetUrl(member.pictureUrl) }))}
      messages={opened?.messages || []}
      currentUserId={currentUser?.id}
      contactsOpen={opened?.contactsOpen}
      readOnly={Boolean(opened?.closed)}
      closed={Boolean(opened?.closed)}
      draft={draft}
      onDraft={setDraft}
      onSend={() => { void sendText(); }}
      sending={sending}
      blocked={blocked}
      onEditBlocked={() => setBlocked('')}
      notice={notice}
      onBack={() => leaveScreen(router, '/contractor/chat')}
      onTalk={() => router.push(`/contractor/talk-to-buildmyhouse?projectId=${projectId}` as any)}
      switcherChats={switcherChats}
      selectedSwitcherId={`group:${groupId}`}
      onSelectChat={(id) => {
        if (id.startsWith('group:')) router.replace(`/contractor/chat?projectId=${projectId}&groupId=${id.slice(6)}` as any);
        else router.replace(`/contractor/chat?projectId=${projectId}` as any);
      }}
      sheet={sheet}
      onOpenSheet={() => setSheet(true)}
      onCloseSheet={() => setSheet(false)}
      onPhoto={() => { void sendAttachment('image'); }}
      onVideo={() => { void sendAttachment('video'); }}
      onFile={() => { void sendAttachment('file'); }}
      locationOpen={locationOpen}
      onOpenLocation={() => { setSheet(false); setLocationOpen(true); }}
      onCloseLocation={() => setLocationOpen(false)}
      onSendLocation={(content, payload) => {
        setLocationOpen(false);
        setSending(true);
        void chatService.sendMessage(conversationId, content, 'location', payload)
          .then(() => refetch())
          .catch((err: any) => setNotice(err?.message || 'The location was not sent.'))
          .finally(() => setSending(false));
      }}
      resolveUrl={(url) => getBackendAssetUrl(url) || url}
      footerNote={opened?.closed ? 'This group is closed.' : 'Material, team and file cards stay in your private chat with the homeowner.'}
      messageId={messageId}
    />
  );
}
