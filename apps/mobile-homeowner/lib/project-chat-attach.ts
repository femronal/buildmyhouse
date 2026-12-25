import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '@/lib/api';
import { prepareImageForUpload } from '@/lib/image-upload';

export async function pickProjectChatAttachment(kind: 'image' | 'video' | 'file') {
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
    return { url: uploaded.url as string, type: 'file' as const };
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
      form.append('file', await response.blob(), prepared.fileName || 'chat-photo.jpg');
    } else {
      form.append('file', { uri: prepared.uri || asset.uri, name: prepared.fileName || 'chat-photo.jpg', type: prepared.mimeType || 'image/jpeg' } as never);
    }
  } else if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    form.append('file', await response.blob(), 'chat-video.mp4');
  } else {
    form.append('file', { uri: asset.uri, name: 'chat-video.mp4', type: asset.mimeType || 'video/mp4' } as never);
  }
  const uploaded = await api.post(kind === 'image' ? '/upload/image' : '/upload/file', form);
  return { url: uploaded.url as string, type: kind === 'image' ? 'image' as const : 'file' as const };
}
