import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { api, API_BASE_URL } from '@/lib/api';
import { getAuthToken, storeAuthToken } from '@/lib/auth';
import JobChatRoom from '@/components/job-chat/JobChatRoom';
import ArtisanJobEntry from '@/components/job-chat/ArtisanJobEntry';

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
  const [declineOpen, setDeclineOpen] = useState(false);
  const [reason, setReason] = useState('busy');
  const [secondsLeft, setSecondsLeft] = useState(10 * 60);
  const [error, setError] = useState('');
  const [sessionChecked, setSessionChecked] = useState(false);

  useEffect(() => {
    if (!token) {
      setSessionChecked(true);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const auth = await getAuthToken();
        if (!auth) return;
        const body = await api.get(`/job-chats/invitations/${token}/resume`);
        if (cancelled || !body?.jobChatId) return;
        setJobId(body.jobChatId);
        if (body.needsAccept) setNeedsAccept(true);
      } catch {
        // A new visitor stays on the name and code form.
      } finally {
        if (!cancelled) setSessionChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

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

  useEffect(() => {
    if (preview?.role !== 'homeowner' || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const host = window.location.host;
    if (host.includes('localhost') || host === 'buildmyhouse.app' || host === 'www.buildmyhouse.app') return;
    window.location.replace(`https://buildmyhouse.app/j/${token}`);
  }, [preview, token]);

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

  const decline = async (chosen?: string) => {
    setBusy(true);
    try {
      await fetch(`${API_BASE_URL}/job-chats/invitations/${token}/decline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: chosen || reason }),
      });
      setNeedsAccept(false);
      setJobId('');
      setDeclineOpen(false);
      setError('Thanks. We will find someone else for this one.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not decline.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!needsAccept) return;
    const timer = setInterval(() => setSecondsLeft((value) => (value > 0 ? value - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [needsAccept]);

  if (jobId && !needsAccept) return <JobChatRoom jobId={jobId} />;
  if (!sessionChecked || (!preview && !error)) return <ActivityIndicator style={{ marginTop: 80 }} color="#111" />;
  if (!preview && error) {
    return (
      <View style={styles.page}>
        <Text style={styles.title}>This link is not open</Text>
        <Text style={styles.body}>{error}</Text>
      </View>
    );
  }
  if (!preview) return <ActivityIndicator style={{ marginTop: 80 }} color="#111" />;

  if (needsAccept) {
    const area = [preview.city, preview.state].filter(Boolean).join(', ');
    const mins = String(Math.floor(secondsLeft / 60)).padStart(1, '0');
    const secs = String(secondsLeft % 60).padStart(2, '0');
    const reasons = [
      ['busy', "I'm busy today", 'Keep sending me jobs'],
      ['too_far', 'Too far for me', "We'll send closer jobs"],
      ['wrong_work', 'Not my kind of work', 'Helps us match you better'],
      ['other', 'Something else', 'Add a short note'],
    ];
    return (
      <View style={styles.page}>
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
          <View style={styles.mapPanel}><Text style={styles.brand}>NEW JOB NEAR YOU</Text><Text style={styles.cardTitle}>{area || 'Area shared in the chat'}</Text></View>
          <Text style={styles.eyebrow}>{preview.serviceCategory}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.title}>{preview.title}</Text>
            <Text style={styles.timer}>{mins}:{secs}</Text>
          </View>
          <Text style={styles.body}>{area}</Text>
          <Text style={styles.body}>{preview.verified ? 'Verified' : 'Not verified yet. We check before any paid work starts.'}</Text>
          <Text style={styles.pay}>{preview.line}</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable style={styles.quietButton} onPress={() => setDeclineOpen(true)} disabled={busy}><Text style={styles.quietText}>Decline</Text></Pressable>
            <Pressable style={[styles.primary, { flex: 1, backgroundColor: '#22C55E' }]} disabled={busy} onPress={async () => {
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
            }}><Text style={styles.primaryText}>{busy ? 'Opening...' : 'Accept job'}</Text></Pressable>
          </View>
          {declineOpen ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.section}>Why can't you take it?</Text>
              <Text style={styles.body}>One tap. The homeowner won't see your reason.</Text>
              {reasons.map(([id, label, hint]) => (
                <Pressable key={id} style={[styles.card, reason === id && { borderColor: '#111' }]} onPress={() => setReason(id)}>
                  <Text style={styles.cardTitle}>{label}</Text>
                  <Text style={styles.muted}>{hint}</Text>
                </Pressable>
              ))}
              <Pressable style={styles.primary} onPress={() => decline(reason)} disabled={busy}><Text style={styles.primaryText}>Decline job</Text></Pressable>
            </View>
          ) : null}
        </ScrollView>
      </View>
    );
  }

  if (!sent && preview.role === 'provider') {
    return (
      <ArtisanJobEntry
        preview={preview}
        name={name}
        email={email}
        busy={busy}
        error={error}
        onName={setName}
        onEmail={setEmail}
        onSubmit={() => { void continueWithCode(); }}
        onDecline={() => { void decline('not_this_time'); }}
      />
    );
  }

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 32 }}>
        <Text style={styles.brand}>BUILDMYHOUSE</Text>
        <Text style={styles.title}>{preview.role === 'provider' ? preview.title : `Your ${preview.serviceCategory.toLowerCase()} is ready to chat`}</Text>
        <Text style={styles.body}>{preview.role === 'provider' ? `${preview.city}${preview.state ? `, ${preview.state}` : ''}` : 'Talk about the job first. You only pay when you agree on a price.'}</Text>
        <View style={styles.card}>
          <Text style={styles.cardLabel}>{preview.role === 'provider' ? 'THE JOB' : 'YOUR JOB'}</Text>
          <Text style={styles.cardTitle}>{preview.title}</Text>
          <Text style={styles.muted}>{preview.city}{preview.state ? `, ${preview.state}` : ''}</Text>
          <Text style={styles.muted}>{preview.verified ? 'ID and papers checked by BuildMyHouse' : 'Not verified yet'}</Text>
        </View>
        <Text style={styles.pay}>{preview.line}</Text>
        <Text style={styles.note}>BuildMyHouse can read this chat to help if anything goes wrong.</Text>
        {!sent ? (
          <>
            <TextInput value={name} onChangeText={setName} placeholder="Your name" placeholderTextColor="#737373" style={styles.input} />
            <TextInput value={email} onChangeText={setEmail} placeholder="Email" autoCapitalize="none" keyboardType="email-address" placeholderTextColor="#737373" style={styles.input} />
          </>
        ) : (
          <>
            <Text style={styles.section}>Confirm it's you</Text>
            <Text style={styles.body}>Enter the 6-digit code we sent to {maskedEmail}. The code works for 10 minutes. That's all we need to start. No password, no form.</Text>
            <TextInput value={code} onChangeText={setCode} placeholder="6 digit code" keyboardType="number-pad" autoComplete="one-time-code" placeholderTextColor="#737373" style={styles.input} />
          </>
        )}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable style={styles.primary} onPress={continueWithCode} disabled={busy}>
          <Text style={styles.primaryText}>{sent ? 'Continue' : 'Open job chat'}</Text>
        </Pressable>
        {sent ? (
          <Pressable onPress={() => { setSent(false); setCode(''); }}>
            <Text style={styles.link}>Didn't get it? Send a new code</Text>
          </Pressable>
        ) : null}
        {preview.role === 'provider' ? (
          <Pressable onPress={() => decline('not_this_time')}><Text style={styles.quietText}>Not this time</Text></Pressable>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = {
  page: { flex: 1, backgroundColor: '#fff', padding: 24 },
  brand: { fontSize: 12, fontWeight: '800' as const, letterSpacing: 1, color: '#111' },
  eyebrow: { color: '#16A34A', fontWeight: '700' as const },
  title: { fontSize: 32, fontWeight: '700' as const, color: '#111', letterSpacing: -0.5 },
  section: { fontSize: 22, fontWeight: '700' as const, color: '#111' },
  body: { fontSize: 16, lineHeight: 22, color: '#525252' },
  pay: { fontSize: 16, lineHeight: 22, color: '#111' },
  note: { color: '#737373', lineHeight: 20 },
  card: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 16, padding: 16, gap: 4 },
  cardLabel: { fontSize: 12, fontWeight: '700' as const, letterSpacing: 0.6, color: '#737373' },
  cardTitle: { fontSize: 18, fontWeight: '700' as const, color: '#111' },
  muted: { color: '#525252' },
  error: { color: '#DC2626' },
  link: { color: '#16A34A', fontWeight: '600' as const, paddingVertical: 8 },
  primary: { backgroundColor: '#111', borderRadius: 999, minHeight: 52, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 16 },
  primaryText: { color: '#fff', fontWeight: '700' as const, textAlign: 'center' as const },
  quietButton: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 999, minHeight: 52, paddingHorizontal: 18, alignItems: 'center' as const, justifyContent: 'center' as const },
  timer: { fontSize: 18, fontWeight: '700' as const },
  mapPanel: { backgroundColor: '#f3f4f6', borderRadius: 16, minHeight: 140, padding: 16, justifyContent: 'flex-end' as const },
  quietText: { textAlign: 'center' as const, color: '#111', paddingVertical: 8 },
  input: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, paddingHorizontal: 12, minHeight: 48, fontSize: 16 },
};
