import { View, Text, ScrollView, TouchableOpacity, TextInput, Image, KeyboardAvoidingView, Platform, ActivityIndicator, Alert, useWindowDimensions } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { ArrowLeft, Send, Paperclip, FileText, Home, User } from "lucide-react-native";
import { useState, useRef, useEffect, useMemo } from "react";
import { chatService, Message } from "@/services/chatService";
import { projectChatService } from "@/services/projectChatService";
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useProject } from "@/hooks/useProject";
import * as ImagePicker from 'expo-image-picker';
import { api } from '@/lib/api';
import { getBackendAssetUrl } from '@/lib/image';
import { prepareImageForUpload } from '@/lib/image-upload';
import { friendlyUploadError } from '@/lib/upload-rules';
import { StoredImage } from '@/components/StoredImage';
import { projectChatHref, projectDashboardHref, talkToBuildMyHouseHref } from '@/lib/project-open';

function getExtensionFromName(name?: string | null) {
  if (!name) return '';
  const clean = name.split('?')[0];
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return '';
  return clean.slice(dot + 1).toLowerCase();
}

function normalizeImageAssetMeta(asset: any, fallbackBase: string) {
  const ext = getExtensionFromName(asset?.fileName || asset?.name || asset?.uri);
  const mime = String(asset?.mimeType || '').toLowerCase();
  const safeExt = ext || (mime.startsWith('image/') ? mime.replace('image/', '') : '');
  const fileName =
    asset?.fileName ||
    asset?.name ||
    `${fallbackBase}-${Date.now()}${safeExt ? `.${safeExt}` : ''}`;
  const mimeType = mime || (safeExt ? `image/${safeExt === 'jpg' ? 'jpeg' : safeExt}` : 'application/octet-stream');
  return { fileName, mimeType };
}

const formatTime = (dateString: string) => {
  const date = new Date(dateString);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const messageDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24 && messageDate.getTime() === today.getTime()) {
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  }
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
};

export default function ChatScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const projectId = params.projectId as string | undefined;
  const contractorId = params.contractorId as string | undefined;
  const { data: currentUser } = useCurrentUser();
  const queryClient = useQueryClient();
  const scrollViewRef = useRef<ScrollView>(null);
  const { width } = useWindowDimensions();
  const desktop = width >= 900;

  const [newMessage, setNewMessage] = useState("");
  const [uploadNotice, setUploadNotice] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const { data: project, isLoading: projectLoading } = useProject(projectId || '');
  const { data: listed, isLoading: chatsLoading } = useQuery({
    queryKey: ['contractor-chats', projectId],
    queryFn: () => projectChatService.list(projectId!),
    enabled: !!projectId,
    refetchInterval: 5000,
  });
  const chats = listed?.chats || [];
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
  const gcName = selected?.name || (project as any)?.generalContractor?.fullName || 'Contractor';
  const gcPicture = getBackendAssetUrl((project as any)?.generalContractor?.pictureUrl);

  const [hasMarkedAsRead, setHasMarkedAsRead] = useState(false);
  useEffect(() => {
    setHasMarkedAsRead(false);
  }, [conversationId]);

  useEffect(() => {
    if (conversationId && messages.length > 0 && !hasMarkedAsRead) {
      chatService.markConversationAsRead(conversationId).then(() => {
        setHasMarkedAsRead(true);
        queryClient.invalidateQueries({ queryKey: ['contractor-chats', projectId] });
      }).catch(() => undefined);
    }
  }, [conversationId, messages.length, hasMarkedAsRead, queryClient, projectId]);

  const sendMessageMutation = useMutation({
    mutationFn: async (content: string) => {
      if (!conversationId) throw new Error('No conversation found');
      return chatService.sendMessage(conversationId, content);
    },
    onSuccess: (result: any) => {
      if (result?.code === 'contact_blocked') {
        Alert.alert('Edit the message', result.message);
        return;
      }
      setNewMessage('');
      refetchOpened();
    },
    onError: (error: any) => {
      Alert.alert('Error', error?.message || 'Failed to send message');
    },
  });

  useEffect(() => {
    if (scrollViewRef.current && messages.length > 0) {
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [messages]);

  const handleSend = () => {
    if (!newMessage.trim()) return;
    sendMessageMutation.mutate(newMessage.trim());
  };

  const uploadImageAttachment = async (uri: string, fileName: string, mimeType: string) => {
    const formData = new FormData();
    if (Platform.OS === 'web') {
      const res = await fetch(uri);
      const blob = await res.blob();
      formData.append('file', blob, fileName);
    } else {
      formData.append('file', { uri, name: fileName, type: mimeType } as any);
    }
    const uploadRes = await api.post('/upload/image', formData);
    return chatService.sendMessage(conversationId!, uploadRes.url, 'image');
  };

  const handlePickPhoto = async () => {
    if (!conversationId || uploadingPhoto) return;
    setUploadNotice('');
    setUploadingPhoto(true);
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (perm.status !== 'granted') {
          Alert.alert('Permission required', 'Please allow photo library access to send images.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = await prepareImageForUpload(result.assets[0]);
      const { fileName, mimeType } = normalizeImageAssetMeta(asset, 'chat-image');
      await uploadImageAttachment(asset.uri, fileName, mimeType);
      refetchOpened();
    } catch (error: any) {
      const message = friendlyUploadError(error);
      setUploadNotice(message);
      Alert.alert('Upload failed', message);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const approveScope = async () => {
    if (!selected?.id) return;
    await projectChatService.approveScope(selected.id);
    refetchOpened();
    queryClient.invalidateQueries({ queryKey: ['contractor-chats', projectId] });
  };

  const askScopeChanges = async () => {
    if (!selected?.id) return;
    await projectChatService.requestScopeChanges(selected.id);
    refetchOpened();
  };

  const renderMessage = (msg: Message) => {
    if (msg.type === 'system') {
      return (
        <View key={msg.id} className="mb-4 items-center px-6">
          <Text className="text-gray-500 text-center text-xs" style={{ fontFamily: 'Poppins_400Regular' }}>
            {msg.content}
          </Text>
        </View>
      );
    }
    const isUser = msg.senderId === currentUser?.id;
    return (
      <View key={msg.id} className={`mb-4 ${isUser ? 'items-end' : 'items-start'}`}>
        {msg.type === "text" && (
          <View className={`max-w-[80%] rounded-3xl px-5 py-3 ${isUser ? 'bg-black' : 'bg-gray-100'}`}>
            <Text className={isUser ? 'text-white' : 'text-black'} style={{ fontFamily: 'Poppins_400Regular' }}>
              {msg.content}
            </Text>
          </View>
        )}
        {msg.type === "image" && (
          <View className="max-w-[80%]">
            <StoredImage uri={getBackendAssetUrl(msg.content)} className="w-64 h-48 rounded-2xl" />
          </View>
        )}
        {msg.type === "file" && (
          <TouchableOpacity className={`max-w-[80%] rounded-2xl px-4 py-3 flex-row items-center ${isUser ? 'bg-black' : 'bg-gray-100'}`}>
            <View className={`w-10 h-10 rounded-xl items-center justify-center ${isUser ? 'bg-white/20' : 'bg-white'}`}>
              <FileText size={20} color={isUser ? '#FFFFFF' : '#000000'} strokeWidth={2} />
            </View>
            <View className="ml-3 flex-1">
              <Text className={isUser ? 'text-white' : 'text-black'} style={{ fontFamily: 'Poppins_500Medium' }} numberOfLines={1}>
                {msg.content}
              </Text>
            </View>
          </TouchableOpacity>
        )}
        <View className="flex-row items-center mt-1 px-2">
          <Text className="text-gray-400 text-xs" style={{ fontFamily: 'Poppins_400Regular' }}>
            {formatTime(msg.createdAt)}
          </Text>
        </View>
      </View>
    );
  };

  const switcher = useMemo(() => (
    <ScrollView horizontal={!desktop} className={desktop ? 'w-56 border-r border-gray-100 px-3 py-4' : 'px-4 py-3'} showsHorizontalScrollIndicator={false}>
      {chats.map((chat: any) => {
        const active = chat.id === selected?.id;
        return (
          <TouchableOpacity
            key={chat.id}
            onPress={() => projectId && router.replace(projectChatHref(projectId, chat.id) as any)}
            className={`mr-2 mb-2 rounded-full px-4 py-2 flex-row items-center ${active ? 'bg-black' : 'bg-gray-100'}`}
          >
            <Text className={active ? 'text-white text-sm' : 'text-black text-sm'} style={{ fontFamily: 'Poppins_600SemiBold' }}>
              {chat.name || chat.role}
            </Text>
            {chat.unreadCount > 0 ? <View className="w-2 h-2 rounded-full bg-[#C6F432] ml-2" /> : null}
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  ), [chats, selected?.id, desktop, projectId, router]);

  if (projectLoading || chatsLoading || conversationLoading) {
    return (
      <View className="flex-1 bg-white items-center justify-center">
        <ActivityIndicator size="large" color="#000" />
        <Text className="text-gray-500 mt-4" style={{ fontFamily: 'Poppins_400Regular' }}>Loading chat...</Text>
      </View>
    );
  }

  if (!projectId) {
    return (
      <View className="flex-1 bg-white items-center justify-center px-6">
        <Text className="text-gray-500 text-center mb-4" style={{ fontFamily: 'Poppins_400Regular' }}>No project found</Text>
        <TouchableOpacity onPress={() => router.push('/(tabs)/home')} className="bg-black rounded-full py-4 px-8">
          <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const scope = opened?.scope;

  return (
    <KeyboardAvoidingView className="flex-1 bg-white" behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      <View className="pt-16 px-6 pb-4 flex-row items-center justify-between border-b border-gray-100">
        <View className="flex-row items-center flex-1">
          <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.push('/(tabs)/home')} className="w-9 h-9 bg-gray-100 rounded-full items-center justify-center mr-2">
            <ArrowLeft size={20} color="#000000" strokeWidth={2} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push('/(tabs)/home')} className="w-9 h-9 bg-black rounded-full items-center justify-center mr-3">
            <Home size={18} color="#FFFFFF" strokeWidth={2} />
          </TouchableOpacity>
          {gcPicture ? (
            <Image source={{ uri: gcPicture }} className="w-10 h-10 rounded-full" resizeMode="cover" />
          ) : (
            <View className="w-10 h-10 rounded-full bg-gray-200 items-center justify-center">
              <User size={18} color="#4B5563" strokeWidth={2} />
            </View>
          )}
          <View className="ml-2 flex-1">
            <Text className="text-base text-black" style={{ fontFamily: 'Poppins_700Bold' }}>{gcName}</Text>
            <Text className="text-gray-500 text-xs" style={{ fontFamily: 'Poppins_400Regular' }}>{selected?.role || 'GC'}</Text>
          </View>
        </View>
        {selected?.dashboardReady ? (
          <TouchableOpacity
            onPress={() => router.push(projectDashboardHref(projectId, selected.id) as any)}
            className="bg-black rounded-full px-3 py-2"
          >
            <Text className="text-white text-xs" style={{ fontFamily: 'Poppins_600SemiBold' }}>Dashboard</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {!desktop ? switcher : null}

      <TouchableOpacity
        onPress={() => router.push(talkToBuildMyHouseHref(projectId) as any)}
        className="mx-4 mt-3 mb-1 rounded-2xl border border-gray-200 px-4 py-3 flex-row items-center justify-between"
      >
        <Text className="text-black text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>Talk to BuildMyHouse</Text>
        <Text className="text-gray-400">›</Text>
      </TouchableOpacity>

      <View className={`flex-1 ${desktop ? 'flex-row' : ''}`}>
        {desktop ? switcher : null}
        <View className="flex-1">
          <ScrollView ref={scrollViewRef} className="flex-1 px-6 py-4" showsVerticalScrollIndicator={false}>
            {messages.length === 0 ? (
              <View className="items-center justify-center py-12">
                <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                  No messages yet. Start the conversation.
                </Text>
              </View>
            ) : messages.map(renderMessage)}

            {scope ? (
              <View className="bg-white border border-gray-200 rounded-3xl p-4 mb-4">
                <Text className="text-xs text-gray-500 mb-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>SCOPE</Text>
                <Text className="text-lg text-black mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>{scope.title}</Text>
                <Text className="text-sm text-gray-700 mb-3" style={{ fontFamily: 'Poppins_400Regular' }}>{scope.scope}</Text>
                {(scope.stages || []).map((stage: any) => (
                  <View key={stage.name} className="flex-row justify-between mb-1">
                    <Text className="text-sm text-black" style={{ fontFamily: 'Poppins_500Medium' }}>{stage.name}</Text>
                    <Text className="text-sm text-black" style={{ fontFamily: 'Poppins_600SemiBold' }}>₦{Number(stage.amount || 0).toLocaleString()}</Text>
                  </View>
                ))}
                {scope.status !== 'accepted' ? (
                  <View className="flex-row mt-3">
                    <TouchableOpacity onPress={approveScope} className="flex-1 bg-[#C6F432] rounded-full py-3 items-center mr-2">
                      <Text className="text-black" style={{ fontFamily: 'Poppins_700Bold' }}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={askScopeChanges} className="flex-1 bg-gray-100 rounded-full py-3 items-center">
                      <Text className="text-black" style={{ fontFamily: 'Poppins_600SemiBold' }}>Ask for changes</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          <View className="px-6 py-4 border-t border-gray-100 bg-white">
            {uploadNotice ? <Text className="text-red-600 text-sm mb-2" style={{ fontFamily: 'Poppins_400Regular' }}>{uploadNotice}</Text> : null}
            {uploadingPhoto ? <Text className="text-gray-500 text-sm mb-2" style={{ fontFamily: 'Poppins_400Regular' }}>Uploading...</Text> : null}
            <View className="flex-row items-center">
              <TouchableOpacity onPress={handlePickPhoto} disabled={uploadingPhoto} className="w-10 h-10 bg-gray-100 rounded-full items-center justify-center mr-2">
                <Paperclip size={20} color="#000000" strokeWidth={2} />
              </TouchableOpacity>
              <View className="flex-1 bg-gray-100 rounded-full px-5 py-3 flex-row items-center">
                <TextInput
                  className="flex-1 text-black"
                  style={{ fontFamily: 'Poppins_400Regular', fontSize: 16 }}
                  placeholder="Type a message..."
                  placeholderTextColor="#A3A3A3"
                  value={newMessage}
                  onChangeText={setNewMessage}
                  multiline
                  maxLength={1000}
                />
              </View>
              <TouchableOpacity
                onPress={handleSend}
                disabled={sendMessageMutation.isPending || !newMessage.trim()}
                className={`w-10 h-10 bg-black rounded-full items-center justify-center ml-2 ${(sendMessageMutation.isPending || !newMessage.trim()) ? 'opacity-50' : ''}`}
              >
                {sendMessageMutation.isPending ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Send size={20} color="#FFFFFF" strokeWidth={2} />}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
