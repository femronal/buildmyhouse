import { useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { API_BASE_URL } from '@/lib/api';

export default function ProjectInviteScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const token = String(params.token || '');
  const [preview, setPreview] = useState<{ name: string; role: string; projectName: string; city?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE_URL}/project-invites/${token}`)
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || 'This link has expired. Ask BuildMyHouse for a new link.');
        setPreview(body);
      })
      .catch((err) => setError(err.message));
  }, [token]);

  const sendSignIn = async () => {
    setError('');
    setBusy(true);
    try {
      const response = await fetch(`${API_BASE_URL}/project-invites/${token}/sign-in`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'The sign-in email was not sent. Try again.');
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The sign-in email was not sent. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#0A1628' }} contentContainerStyle={{ padding: 24, paddingTop: 80 }}>
      <Head>
        <meta name="referrer" content="no-referrer" />
      </Head>
      <Text style={{ fontSize: 12, color: '#C6F432', fontFamily: 'Poppins_700Bold' }}>BUILDMYHOUSE</Text>
      <Text style={{ fontSize: 32, color: '#fff', marginTop: 12, fontFamily: 'Poppins_700Bold' }}>
        {preview ? preview.projectName : 'Opening your invite'}
      </Text>
      {preview ? (
        <Text style={{ color: '#CBD5E1', marginTop: 8, fontFamily: 'Poppins_400Regular' }}>
          You were added as {preview.role}{preview.city ? ` in ${preview.city}` : ''}. We will email a sign-in link to the address on this invite.
        </Text>
      ) : null}
      {sent ? (
        <Text style={{ color: '#fff', marginTop: 16, fontFamily: 'Poppins_400Regular' }}>
          Check your email. Tap Open my chat.
        </Text>
      ) : null}
      {error ? <Text style={{ color: '#FCA5A5', marginTop: 16, fontFamily: 'Poppins_400Regular' }}>{error}</Text> : null}
      {!preview && !error ? <ActivityIndicator color="#C6F432" style={{ marginTop: 24 }} /> : null}
      {preview ? (
        <Pressable onPress={() => { void sendSignIn(); }} disabled={busy} style={{ backgroundColor: '#C6F432', borderRadius: 999, paddingVertical: 16, alignItems: 'center', marginTop: 24 }}>
          {busy ? <ActivityIndicator color="#0A1628" /> : (
            <Text style={{ color: '#0A1628', fontFamily: 'Poppins_700Bold' }}>{sent ? 'Send the email again' : 'Email a sign-in link'}</Text>
          )}
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
