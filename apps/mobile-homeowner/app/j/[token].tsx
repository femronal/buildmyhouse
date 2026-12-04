import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { api, API_BASE_URL } from '@/lib/api';
import { storeAuthToken } from '@/lib/auth';
import JobChatRoom from '@/components/job-chat/JobChatRoom';

type Preview = {
  role: 'homeowner' | 'provider';
  title: string;
  serviceCategory: string;
  city: string;
  state: string;
  verified: boolean;
  line: string;
};

export default function JobChatLinkScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const token = String(params.token || '');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState('');
  const [needsAccept, setNeedsAccept] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE_URL}/job-chats/invitations/${token}`)
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || 'This link has expired. Ask BuildMyHouse for a new one.');
        setPreview(body);
      })
      .catch((err) => setError(err.message));
  }, [token]);

  const maskedEmail = useMemo(() => {
    const [user, host] = email.split('@');
    if (!user || !host) return email;
    return `${user.slice(0, 2)}…@${host}`;
  }, [email]);

  const continueWithCode = async () => {
    setError('');
    setBusy(true);
    try {
      if (!sent) {
        const response = await fetch(`${API_BASE_URL}/job-chats/invitations/${token}/code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, name }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || 'Could not send the code.');
        setSent(true);
        return;
      }
      const response = await fetch(`${API_BASE_URL}/job-chats/invitations/${token}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'Could not open the chat.');
      await storeAuthToken(body.token);
      setJobId(body.jobChatId);
      if (preview?.role === 'provider') setNeedsAccept(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not continue.');
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    setBusy(true);
    try {
      await fetch(`${API_BASE_URL}/job-chats/invitations/${token}/decline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'not_this_time' }),
      });
      setNeedsAccept(false);
      setJobId('');
      setError('Thanks. We will find someone else for this one.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not decline.');
    } finally {
      setBusy(false);
    }
  };

  if (!preview && error) {
    return (
      <View style={styles.page}>
        <Text style={styles.title}>This link is not open</Text>
        <Text style={styles.body}>{error}</Text>
      </View>
    );
  }
  if (!preview) return <ActivityIndicator style={{ marginTop: 80 }} color="#111" />;
  if (jobId && !needsAccept) return <JobChatRoom jobId={jobId} />;

  if (needsAccept) {
    return (
      <View style={styles.page}>
        <Text style={styles.eyebrow}>A paid job near you</Text>
        <Text style={styles.title}>{preview.title}</Text>
        <Text style={styles.body}>{preview.serviceCategory} · {preview.city}, {preview.state}</Text>
        <Text style={styles.body}>{preview.verified ? 'ID and papers checked by BuildMyHouse' : 'Not verified yet. We check before any paid work starts.'}</Text>
        <Text style={styles.pay}>{preview.line}</Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable style={styles.primary} disabled={busy} onPress={async () => {
          setBusy(true);
          setError('');
          try {
            await api.post(`/job-chats/${jobId}/accept`, {});
            setNeedsAccept(false);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not join this job.');
          } finally {
            setBusy(false);
          }
        }}>
          <Text style={styles.primaryText}>{busy ? 'Opening...' : `I'm free. Chat about ${preview.title}`}</Text>
        </Pressable>
        <Pressable style={styles.quiet} onPress={decline} disabled={busy}>
          <Text style={styles.quietText}>Not this time</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ gap: 12 }}>
        <Text style={styles.eyebrow}>{preview.role === 'provider' ? 'A paid job near you' : 'Job chat'}</Text>
        <Text style={styles.title}>{preview.title}</Text>
        <Text style={styles.body}>{preview.serviceCategory} · {preview.city}, {preview.state}</Text>
        <Text style={styles.body}>{preview.verified ? 'ID and papers checked by BuildMyHouse' : 'Not verified yet. We check before any paid work starts.'}</Text>
        <Text style={styles.pay}>{preview.line}</Text>
        <Text style={styles.note}>BuildMyHouse can read this chat to help if anything goes wrong.</Text>
        <TextInput value={name} onChangeText={setName} placeholder="Your name" placeholderTextColor="#737373" style={styles.input} />
        <TextInput value={email} onChangeText={setEmail} placeholder="Email" autoCapitalize="none" keyboardType="email-address" placeholderTextColor="#737373" style={styles.input} />
        {sent ? (
          <>
            <Text style={styles.body}>Enter the 6-digit code we sent to {maskedEmail}. It works for 10 minutes.</Text>
            <TextInput value={code} onChangeText={setCode} placeholder="6 digit code" keyboardType="number-pad" autoComplete="one-time-code" placeholderTextColor="#737373" style={styles.input} />
          </>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable style={styles.primary} onPress={continueWithCode} disabled={busy}>
          <Text style={styles.primaryText}>{sent ? 'Open job chat' : 'Email me a code'}</Text>
        </Pressable>
        {sent ? (
          <Pressable onPress={() => { setSent(false); setCode(''); }}>
            <Text style={styles.link}>Didn't get it? Send a new code</Text>
          </Pressable>
        ) : null}
        {preview.role === 'provider' ? (
          <Pressable onPress={decline}><Text style={styles.quietText}>Not this time</Text></Pressable>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = {
  page: { flex: 1, backgroundColor: '#fff', padding: 24, gap: 12 },
  eyebrow: { color: '#16A34A', fontWeight: '700' as const },
  title: { fontSize: 28, fontWeight: '700' as const, color: '#111' },
  body: { fontSize: 16, lineHeight: 22, color: '#111' },
  pay: { fontSize: 16, lineHeight: 22, color: '#111' },
  note: { color: '#737373', lineHeight: 20 },
  error: { color: '#DC2626' },
  link: { color: '#16A34A', fontWeight: '600' as const, paddingVertical: 8 },
  primary: { backgroundColor: '#22C55E', borderRadius: 12, minHeight: 48, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 16 },
  primaryText: { color: '#111', fontWeight: '700' as const, textAlign: 'center' as const },
  quiet: { minHeight: 44, alignItems: 'center' as const, justifyContent: 'center' as const },
  quietText: { textAlign: 'center' as const, color: '#111', paddingVertical: 8 },
  input: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, paddingHorizontal: 12, minHeight: 48 },
};
