import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput } from 'react-native';
import { API_BASE_URL } from '@/lib/api';
import { storeAuthToken } from '@/lib/auth';

export default function ProjectInviteScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const token = String(params.token || '');
  const router = useRouter();
  const [preview, setPreview] = useState<{ name: string; role: string; projectName: string; city?: string } | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE_URL}/project-invites/${token}`)
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || 'This link has expired. Ask BuildMyHouse for a new one.');
        setPreview(body);
        if (body.name) setEmail('');
      })
      .catch((err) => setError(err.message));
  }, [token]);

  const continueWithCode = async () => {
    setError('');
    setBusy(true);
    try {
      if (!sent) {
        const response = await fetch(`${API_BASE_URL}/project-invites/${token}/code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || 'Could not send the code.');
        setSent(true);
        return;
      }
      const response = await fetch(`${API_BASE_URL}/project-invites/${token}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'Could not open the chat.');
      await storeAuthToken(body.token);
      router.replace((body.jobChatId ? `/job-chats/${body.jobChatId}` : `/contractor/chat?projectId=${body.projectId}`) as any);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not continue.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView className="flex-1 bg-white" contentContainerStyle={{ padding: 24, paddingTop: 80 }}>
      <Text className="text-xs text-gray-500" style={{ fontFamily: 'Poppins_700Bold' }}>BUILDMYHOUSE</Text>
      <Text className="text-3xl text-black mt-3" style={{ fontFamily: 'Poppins_700Bold' }}>
        {preview ? `${preview.projectName}` : 'Opening your invite'}
      </Text>
      {preview ? (
        <Text className="text-gray-600 mt-2" style={{ fontFamily: 'Poppins_400Regular' }}>
          You were added as {preview.role}{preview.city ? ` in ${preview.city}` : ''}. Enter the email this invite was sent to, then the code.
        </Text>
      ) : null}
      {error ? <Text className="text-red-600 mt-4" style={{ fontFamily: 'Poppins_400Regular' }}>{error}</Text> : null}
      <TextInput
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        placeholder="Email address"
        placeholderTextColor="#A3A3A3"
        className="border border-gray-200 rounded-2xl px-4 py-3 mt-6"
        style={{ fontFamily: 'Poppins_400Regular', fontSize: 16 }}
      />
      {sent ? (
        <TextInput
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          placeholder="6 digit code"
          placeholderTextColor="#A3A3A3"
          className="border border-gray-200 rounded-2xl px-4 py-3 mt-3"
          style={{ fontFamily: 'Poppins_400Regular', fontSize: 16 }}
        />
      ) : null}
      <Pressable onPress={continueWithCode} disabled={busy} className="bg-[#C6F432] rounded-full py-4 items-center mt-6">
        {busy ? <ActivityIndicator color="#111" /> : (
          <Text className="text-black" style={{ fontFamily: 'Poppins_700Bold' }}>{sent ? 'Open the chat' : 'Email me a code'}</Text>
        )}
      </Pressable>
    </ScrollView>
  );
}
