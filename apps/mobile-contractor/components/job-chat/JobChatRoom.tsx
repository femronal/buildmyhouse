import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { storedJobChatLink } from '@/lib/job-invite-device';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '@/lib/api';
import { leaveScreen } from '@/lib/leave-screen';
import { firstParam, knownOpenAction } from '@/lib/gc-home-links';
import SharedRoom, { type JobChatClient } from '@buildmyhouse/shared-ui/src/job-chat/JobChatRoom';
import { chatPresenceAdapters } from '@/lib/chat-presence';

async function upload(kind: 'image' | 'video' | 'file') {
  if (kind === 'file') {
    const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (picked.canceled || !picked.assets?.[0]) return null;
    const asset = picked.assets[0];
    const form = new FormData();
    if (Platform.OS === 'web') {
      const response = await fetch(asset.uri);
      form.append('file', await response.blob(), asset.name || 'document');
    } else {
      form.append('file', { uri: asset.uri, name: asset.name || 'document', type: asset.mimeType || 'application/octet-stream' } as never);
    }
    const uploaded = await api.post('/upload/file', form);
    return { url: uploaded.url as string, type: 'file', name: asset.name };
  }
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return null;
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: kind === 'video' ? ImagePicker.MediaTypeOptions.Videos : ImagePicker.MediaTypeOptions.Images,
    quality: 0.7,
  });
  if (picked.canceled || !picked.assets[0]) return null;
  const asset = picked.assets[0];
  const form = new FormData();
  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    form.append('file', await response.blob(), kind === 'video' ? 'job-video.mp4' : 'job-photo.jpg');
  } else {
    form.append('file', { uri: asset.uri, name: kind === 'video' ? 'job-video.mp4' : 'job-photo.jpg', type: asset.mimeType || (kind === 'video' ? 'video/mp4' : 'image/jpeg') } as never);
  }
  const uploaded = await api.post(kind === 'image' ? '/upload/image' : '/upload/file', form);
  return { url: uploaded.url as string, type: kind, name: asset.fileName || undefined };
}

const client: JobChatClient = api;

export default function JobChatRoom({ jobId }: { jobId: string }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ open?: string; cardId?: string; from?: string }>();
  const fromHome = firstParam(params.from) === 'home';
  const open = knownOpenAction(params.open);
  const [inviteToken, setInviteToken] = useState('');
  useEffect(() => {
    void storedJobChatLink(jobId).then((token) => setInviteToken(token || ''));
  }, [jobId]);
  return (
    <SharedRoom
      jobId={jobId}
      client={client}
      projectPath={(id) => `https://gc.buildmyhouse.app/contractor/chat?projectId=${id}`}
      onUpload={upload}
      onBack={() => leaveScreen(router, fromHome ? '/contractor/gc-dashboard' : '/job-chats')}
      onContactPreference={() => router.push('/contact-preference' as never)}
      sessionExpiredLine={inviteToken ? 'Enter a new code to open your chat' : 'Open your chat link again to get a new code.'}
      onSessionExpired={() => {
        void storedJobChatLink(jobId).then((token) => {
          if (!token) return;
          const key = `bmh.codeAgain.${jobId}`;
          if (typeof sessionStorage !== 'undefined') {
            if (sessionStorage.getItem(key)) return;
            sessionStorage.setItem(key, '1');
          }
          router.replace(`/j/${token}` as never);
        });
      }}
      onVerify={() => {
        if (Platform.OS === 'web') window.location.assign('/contractor/verification');
        else Linking.openURL('https://gc.buildmyhouse.app/contractor/verification');
      }}
      onMoreWork={() => {
        if (Platform.OS === 'web') window.location.assign('/job-chats');
        else Linking.openURL('https://gc.buildmyhouse.app/job-chats');
      }}
      theme="dark"
      initialAction={open ? { open, cardId: firstParam(params.cardId) || null } : undefined}
      onInitialActionHandled={() => {
        router.setParams({ open: '', cardId: '' } as any);
      }}
      presence={chatPresenceAdapters()}
    />
  );
}
