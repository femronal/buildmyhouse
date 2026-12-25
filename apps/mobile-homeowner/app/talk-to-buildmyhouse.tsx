import { View, Text, ScrollView, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { projectChatService } from '@/services/projectChatService';
import { projectChatHref } from '@/lib/project-open';

export default function TalkToBuildMyHouseScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const projectId = String(params.projectId || '');
  const [tab, setTab] = useState<'talk' | 'disputes'>('talk');
  const [text, setText] = useState('');
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['talk', projectId],
    queryFn: () => projectChatService.talk(projectId),
    enabled: !!projectId,
    refetchInterval: 4000,
  });
  const { data: disputes = [] } = useQuery({
    queryKey: ['stage-disputes', projectId],
    queryFn: () => projectChatService.stageDisputes(projectId),
    enabled: !!projectId,
  });

  const send = useMutation({
    mutationFn: (content: string) => projectChatService.sendTalk(projectId, content),
    onSuccess: () => {
      setText('');
      queryClient.invalidateQueries({ queryKey: ['talk', projectId] });
    },
  });

  const askAdd = useMutation({
    mutationFn: () => projectChatService.askAddContractor(projectId, 'Add a contractor'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['talk', projectId] }),
  });

  if (!projectId) {
    return (
      <View className="flex-1 bg-white items-center justify-center">
        <Text style={{ fontFamily: 'Poppins_400Regular' }}>Open this from a project chat.</Text>
      </View>
    );
  }

  const messages = data?.messages || [];

  return (
    <KeyboardAvoidingView className="flex-1 bg-white" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View className="pt-16 px-6 pb-4 border-b border-gray-100">
        <TouchableOpacity onPress={() => router.push(projectChatHref(projectId) as any)}>
          <Text className="text-gray-500 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>Back to chat</Text>
        </TouchableOpacity>
        <Text className="text-2xl text-black" style={{ fontFamily: 'Poppins_700Bold' }}>Talk to BuildMyHouse</Text>
        <Text className="text-gray-500 text-sm mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
          Only you and BuildMyHouse can see this chat. Ask a question, get help, or ask us to mediate.
        </Text>
        <View className="flex-row mt-4">
          <TouchableOpacity onPress={() => setTab('talk')} className={`rounded-full px-4 py-2 mr-2 ${tab === 'talk' ? 'bg-black' : 'bg-gray-100'}`}>
            <Text className={tab === 'talk' ? 'text-white' : 'text-black'} style={{ fontFamily: 'Poppins_600SemiBold' }}>Chat with BuildMyHouse</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setTab('disputes')} className={`rounded-full px-4 py-2 ${tab === 'disputes' ? 'bg-black' : 'bg-gray-100'}`}>
            <Text className={tab === 'disputes' ? 'text-white' : 'text-black'} style={{ fontFamily: 'Poppins_600SemiBold' }}>Stage disputes</Text>
          </TouchableOpacity>
        </View>
      </View>

      {tab === 'disputes' ? (
        <ScrollView className="flex-1 px-6 py-4">
          {(disputes as any[]).length === 0 ? (
            <Text className="text-gray-500" style={{ fontFamily: 'Poppins_400Regular' }}>No stage disputes on this project.</Text>
          ) : (disputes as any[]).map((dispute) => (
            <View key={dispute.id} className="border border-gray-200 rounded-2xl p-4 mb-3">
              <Text className="text-black" style={{ fontFamily: 'Poppins_600SemiBold' }}>{dispute.stage?.name || 'Stage'}</Text>
              <Text className="text-gray-500 text-sm mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>{dispute.status}</Text>
            </View>
          ))}
        </ScrollView>
      ) : (
        <>
          <ScrollView className="flex-1 px-6 py-4">
            {isLoading ? <ActivityIndicator /> : null}
            {messages.length === 0 ? (
              <Text className="text-gray-500 text-center mt-8" style={{ fontFamily: 'Poppins_400Regular' }}>
                Ask BuildMyHouse a question, get help with your project, or ask us to mediate.
              </Text>
            ) : messages.map((msg: any) => (
              <View key={msg.id} className={`mb-3 ${msg.sender?.role === 'admin' || msg.senderId !== data?.person?.id ? 'items-start' : 'items-end'}`}>
                <View className={`max-w-[80%] rounded-3xl px-4 py-3 ${msg.senderId === data?.person?.id ? 'bg-black' : 'bg-gray-100'}`}>
                  <Text className={msg.senderId === data?.person?.id ? 'text-white' : 'text-black'} style={{ fontFamily: 'Poppins_400Regular' }}>{msg.content}</Text>
                </View>
              </View>
            ))}
            <TouchableOpacity onPress={() => askAdd.mutate()} className="mt-4 rounded-2xl border border-gray-200 px-4 py-3">
              <Text className="text-black" style={{ fontFamily: 'Poppins_600SemiBold' }}>Add a contractor</Text>
              <Text className="text-gray-500 text-xs mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>Ask BuildMyHouse to add someone such as a lawyer, architect, or surveyor.</Text>
            </TouchableOpacity>
          </ScrollView>
          <View className="px-6 py-4 border-t border-gray-100 flex-row items-center">
            <TextInput
              className="flex-1 bg-gray-100 rounded-full px-5 py-3 text-black"
              style={{ fontFamily: 'Poppins_400Regular', fontSize: 16 }}
              placeholder="Type a message..."
              placeholderTextColor="#A3A3A3"
              value={text}
              onChangeText={setText}
            />
            <TouchableOpacity
              onPress={() => text.trim() && send.mutate(text.trim())}
              className="ml-2 bg-black rounded-full px-4 py-3"
            >
              <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>Send</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
}
