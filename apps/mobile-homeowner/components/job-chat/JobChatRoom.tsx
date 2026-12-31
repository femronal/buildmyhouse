import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { chatBackHref } from '@/lib/home-chips';
import { storedJobChatLink } from '@/lib/job-invite-device';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '@/lib/api';
import { prepareImageForUpload } from '@/lib/image-upload';
import { leaveScreen } from '@/lib/leave-screen';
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
  if (kind === 'image') {
    const prepared = await prepareImageForUpload(asset);
    if (Platform.OS === 'web') {
      const response = await fetch(prepared.uri || asset.uri);
      form.append('file', await response.blob(), prepared.fileName || 'job-photo.jpg');
    } else {
      form.append('file', { uri: prepared.uri || asset.uri, name: prepared.fileName || 'job-photo.jpg', type: prepared.mimeType || 'image/jpeg' } as never);
    }
  } else if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    form.append('file', await response.blob(), 'job-video.mp4');
  } else {
    form.append('file', { uri: asset.uri, name: 'job-video.mp4', type: asset.mimeType || 'video/mp4' } as never);
  }
  const uploaded = await api.post(kind === 'image' ? '/upload/image' : '/upload/file', form);
  return { url: uploaded.url as string, type: kind, name: asset.fileName || undefined };
}

const client: JobChatClient = api;

export default function JobChatRoom({ jobId }: { jobId: string }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ from?: string }>();
  const from = typeof params.from === 'string' ? params.from : '';
  const [inviteToken, setInviteToken] = useState('');
  useEffect(() => {
    void storedJobChatLink(jobId).then((token) => setInviteToken(token || ''));
  }, [jobId]);
  return (
    <SharedRoom
      jobId={jobId}
      client={client}
      projectPath={(id, contractorId) => contractorId
        ? `https://buildmyhouse.app/chat?projectId=${id}&contractorId=${encodeURIComponent(contractorId)}`
        : `https://buildmyhouse.app/chat?projectId=${id}`}
      onUpload={upload}
      onBack={() => leaveScreen(router, chatBackHref(from, '/(tabs)/chats'))}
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
      theme="light"
      presence={chatPresenceAdapters()}
    />
  );
}
