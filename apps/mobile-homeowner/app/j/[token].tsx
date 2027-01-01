import { useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { API_BASE_URL } from '@/lib/api';
import { getAuthToken, storeAuthToken, touchAuthActivity } from '@/lib/auth';
import { jobInviteDeviceSecret, rememberJobChatDevice, rememberJobChatLink, storedJobChatDeviceSecret } from '@/lib/job-invite-device';
import { clearStartDraft } from '@/lib/start-project/store';
import { VerificationCodeStep } from '@buildmyhouse/shared-ui';
import HomeownerJobEntry from '@/components/job-chat/HomeownerJobEntry';
import {
  isCodeRequired,
  jobVerificationOptions,
  jobVerificationStatus,
  sendJobVerification,
  verifyJobInvitation,
} from '@/lib/chat-code';

const SLOW_LINE = 'The connection is slow. Try again.';
const JOIN_TIMEOUT_MS = 12000;
const OPEN_LINE = 'This chat link is already open on another phone. Ask BuildMyHouse for a new link.';

async function fetchWithin(url: string, init?: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), JOIN_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    throw new Error(SLOW_LINE);
  } finally {
    clearTimeout(timer);
  }
}

function DeferredJobChat({ jobId }: { jobId: string }) {
  const [Room, setRoom] = useState<ComponentType<{ jobId: string }> | null>(null);
  useEffect(() => {
    let cancelled = false;
    void import('@/components/job-chat/JobChatRoom').then((mod) => {
      if (!cancelled) setRoom(() => mod.default);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  if (!Room) return <ActivityIndicator style={{ marginTop: 80 }} color="#111" />;
  return <Room jobId={jobId} />;
}

type Preview = {
  role: 'homeowner' | 'provider';
  title: string;
  serviceCategory: string;
  city: string;
  state: string;
  line: string;
  jobChatId?: string;
  emailLinkOnly?: boolean;
  claimed?: boolean;
  hasEmail?: boolean;
  name?: string | null;
};

export default function JobChatLinkScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const token = String(params.token || '');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const claimOnce = useRef(false);
  const [jobId, setJobId] = useState('');
  const [needsAccept, setNeedsAccept] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [reason, setReason] = useState('busy');
  const [secondsLeft, setSecondsLeft] = useState(10 * 60);
  const [error, setError] = useState('');
  const [sessionChecked, setSessionChecked] = useState(false);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [askSwitch, setAskSwitch] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [needCode, setNeedCode] = useState(false);
  const [deviceSecret, setDeviceSecret] = useState('');
  const [started, setStarted] = useState(false);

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
        setSignedIn(true);
        const response = await fetchWithin(`${API_BASE_URL}/job-chats/invitations/${token}/resume`, {
          headers: { Authorization: `Bearer ${auth}` },
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || cancelled || !body?.jobChatId) return;
        void touchAuthActivity();
        setJobId(body.jobChatId);
        if (body.needsAccept) setNeedsAccept(true);
      } catch {
        // Stay on the opening screen and claim or reopen next.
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
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetchWithin(`${API_BASE_URL}/job-chats/invitations/${token}`);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || 'This link has expired. Ask BuildMyHouse for a new link.');
        if (!cancelled) {
          setError('');
          setPreview(body);
          if (body.jobChatId) void rememberJobChatLink(body.jobChatId, token);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : SLOW_LINE);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, previewAttempt]);

  useEffect(() => {
    if (preview?.role !== 'provider' || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const host = window.location.host;
    if (host.includes('localhost') || host.startsWith('gc.')) return;
    window.location.replace(`https://gc.buildmyhouse.app/j/${token}`);
  }, [preview, token]);

  const openWithSecret = async (deviceSecret: string) => {
    const auth = await getAuthToken();
    const headers = { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) };
    const reopen = await fetchWithin(`${API_BASE_URL}/job-chats/invitations/${token}/reopen`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ deviceSecret }),
    });
    const reopenBody = await reopen.json().catch(() => ({}));
    if (reopen.ok) return reopenBody;
    const error = new Error(reopenBody.message || 'Could not open the chat.') as Error & { code?: string };
    error.code = reopenBody.code;
    throw error;
  };

  useEffect(() => {
    if (!token || !preview || jobId || !sessionChecked || askSwitch) return;
    if (signedIn && !jobId) setAskSwitch(true);
  }, [token, preview, jobId, sessionChecked, signedIn, askSwitch]);

  useEffect(() => {
    if (!token || !preview || jobId || !sessionChecked || !started || claimOnce.current || askSwitch) return;
    if (preview.role === 'provider' && Platform.OS === 'web' && typeof window !== 'undefined') {
      const host = window.location.host;
      if (!(host.includes('localhost') || host.startsWith('gc.'))) return;
    }
    claimOnce.current = true;
    let cancelled = false;
    void (async () => {
      setBusy(true);
      try {
        const secret = await jobInviteDeviceSecret(token);
        setDeviceSecret(secret);
        let body;
        try {
          body = await openWithSecret(secret);
        } catch (err) {
          const jobSecret = preview.jobChatId ? await storedJobChatDeviceSecret(preview.jobChatId) : null;
          if (jobSecret && jobSecret !== secret) {
            try {
              body = await openWithSecret(jobSecret);
            } catch (inner) {
              if (!cancelled) setNeedCode(true);
              return;
            }
          } else {
            if (!cancelled) setNeedCode(true);
            return;
          }
        }
        if (cancelled) return;
        await storeAuthToken(body.token);
        if (body.jobChatId) {
          await rememberJobChatDevice(body.jobChatId, secret);
          await rememberJobChatLink(body.jobChatId, token);
          if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(`bmh.codeAgain.${body.jobChatId}`);
        }
        setJobId(body.jobChatId);
        setNeedsAccept(Boolean(body.needsAccept));
      } catch (err) {
        if (!cancelled && isCodeRequired(err)) setNeedCode(true);
        else if (!cancelled) setError(err instanceof Error ? err.message : 'Could not open the chat.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, preview, jobId, sessionChecked, started, askSwitch]);

  const decline = async (chosen?: string) => {
    setBusy(true);
    try {
      const deviceSecret = await jobInviteDeviceSecret(token);
      const auth = await getAuthToken();
      await fetchWithin(`${API_BASE_URL}/job-chats/invitations/${token}/decline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        body: JSON.stringify({ reason: chosen || reason, deviceSecret }),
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

  const requestSignIn = async () => {
    const response = await fetchWithin(`${API_BASE_URL}/job-chats/invitations/${token}/sign-in`, { method: 'POST' });
    const body = await response.json().catch(() => ({}));
    setError(response.ok ? 'Check your email. Tap Open my chat.' : (body.message || error));
  };

  const askNewLink = async () => {
    const response = await fetchWithin(`${API_BASE_URL}/job-chats/invitations/${token}/new-link`, { method: 'POST' });
    const body = await response.json().catch(() => ({}));
    setError(body.line || body.message || error);
  };

  if (jobId && !needsAccept) return <DeferredJobChat jobId={jobId} />;

  const showLanding = Boolean(preview && sessionChecked && !jobId && !askSwitch && !needCode && !needsAccept && !started && preview.role === 'homeowner');
  const opening = !sessionChecked || (!preview && !error) || (started && preview && !jobId && !error && !askSwitch && !needCode && (busy || !claimOnce.current));

  if (showLanding && preview) {
    return (
      <>
        <Head>
          <meta name="referrer" content="no-referrer" />
        </Head>
        <HomeownerJobEntry preview={preview} busy={busy} error="" onSubmit={() => setStarted(true)} />
      </>
    );
  }

  return (
    <View style={styles.page}>
      <Head>
        <meta name="referrer" content="no-referrer" />
      </Head>
      {opening ? (
        <>
          <ActivityIndicator style={{ marginTop: 80 }} color="#111" />
          <Text style={styles.body}>Opening your chat</Text>
        </>
      ) : null}
      {!preview && error ? (
        <>
          <Text style={styles.title}>{error === SLOW_LINE ? 'Still trying to open this chat' : 'This link is not open'}</Text>
          <Text style={styles.body}>{error}</Text>
          {error === SLOW_LINE ? (
            <Pressable style={styles.primary} onPress={() => { setError(''); setPreviewAttempt((attempt) => attempt + 1); }}>
              <Text style={styles.primaryText}>Try again</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.quietButton} onPress={() => { void askNewLink(); }}>
              <Text style={styles.quietText}>Ask for a new link</Text>
            </Pressable>
          )}
        </>
      ) : null}
      {askSwitch && preview && !jobId ? (
        <>
          <Text style={styles.title}>This browser is signed in to another account</Text>
          <Text style={styles.body}>Open this chat only if it is yours. Your current login will stay until this chat opens.</Text>
          <Pressable style={styles.primary} onPress={() => { setSignedIn(false); setAskSwitch(false); claimOnce.current = false; setStarted(true); }}>
            <Text style={styles.primaryText}>Open this chat</Text>
          </Pressable>
        </>
      ) : null}
      {needsAccept && preview ? (
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
          <View style={styles.mapPanel}><Text style={styles.brand}>NEW JOB NEAR YOU</Text><Text style={styles.cardTitle}>{[preview.city, preview.state].filter(Boolean).join(', ') || 'Area shared in the chat'}</Text></View>
          <Text style={styles.eyebrow}>{preview.serviceCategory}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.title}>{preview.title}</Text>
            <Text style={styles.timer}>{`${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`}</Text>
          </View>
          <Text style={styles.body}>{[preview.city, preview.state].filter(Boolean).join(', ')}</Text>
          <Text style={styles.body}>BuildMyHouse checks the artisan's details before paid work starts.</Text>
          <Text style={styles.pay}>{preview.line}</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable style={styles.quietButton} onPress={() => setDeclineOpen(true)} disabled={busy}><Text style={styles.quietText}>Decline</Text></Pressable>
            <Pressable style={[styles.primary, { flex: 1, backgroundColor: '#22C55E' }]} disabled={busy} onPress={async () => {
              setBusy(true);
              setError('');
              try {
                const auth = await getAuthToken();
                const response = await fetchWithin(`${API_BASE_URL}/job-chats/${jobId}/accept`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
                });
                const body = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(body.message || 'Could not join this job.');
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
              {[
                ['busy', "I'm busy today", 'Keep sending me jobs'],
                ['too_far', 'Too far for me', "We'll send closer jobs"],
                ['wrong_work', 'Not my kind of work', 'Helps us match you better'],
                ['other', 'Something else', 'Add a short note'],
              ].map(([id, label, hint]) => (
                <Pressable key={id} style={[styles.card, reason === id && { borderColor: '#111' }]} onPress={() => setReason(id)}>
                  <Text style={styles.cardTitle}>{label}</Text>
                  <Text style={styles.muted}>{hint}</Text>
                </Pressable>
              ))}
              <Pressable style={styles.primary} onPress={() => decline(reason)} disabled={busy}><Text style={styles.primaryText}>Decline job</Text></Pressable>
            </View>
          ) : null}
        </ScrollView>
      ) : null}
      {needCode && preview && !jobId ? (
        <VerificationCodeStep
          name={preview.name}
          heading={typeof sessionStorage !== 'undefined' && preview.jobChatId && sessionStorage.getItem(`bmh.codeAgain.${preview.jobChatId}`) ? 'Enter a new code to open your chat' : undefined}
          submitLabel="Open chat"
          loadOptions={() => jobVerificationOptions(token, deviceSecret)}
          send={(channel, phone, enteredName) => sendJobVerification(token, deviceSecret, channel, phone, enteredName)}
          status={(challengeId) => jobVerificationStatus(token, deviceSecret, challengeId)}
          verify={(challengeId, code) => verifyJobInvitation(token, deviceSecret, challengeId, code)}
          onVerified={async (result: any) => {
            await storeAuthToken(result.token);
            if (result.jobChatId) {
              await rememberJobChatDevice(result.jobChatId, deviceSecret);
              await rememberJobChatLink(result.jobChatId, token);
              if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(`bmh.codeAgain.${result.jobChatId}`);
            }
            setNeedCode(false);
            setJobId(result.jobChatId);
            setNeedsAccept(Boolean(result.needsAccept));
            if (typeof sessionStorage !== 'undefined') {
              sessionStorage.removeItem('bmh.startInvite');
            }
            clearStartDraft();
          }}
        />
      ) : null}
      {preview && !jobId && error && !askSwitch && !needCode ? (
        <>
          <Text style={styles.title}>{error === OPEN_LINE ? 'This chat is already open' : 'This chat did not open'}</Text>
          <Text style={styles.body}>{error}</Text>
          {preview.hasEmail || error.includes('another phone') || error.includes('email') ? (
            <Pressable style={styles.primary} onPress={() => { void requestSignIn(); }}>
              <Text style={styles.primaryText}>Email a sign-in link</Text>
            </Pressable>
          ) : null}
          <Pressable style={styles.quietButton} onPress={() => { void askNewLink(); }}>
            <Text style={styles.quietText}>Ask for a new link</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const styles = {
  page: { flex: 1, backgroundColor: '#fff', padding: 24, gap: 12 },
  brand: { fontSize: 12, fontWeight: '800' as const, letterSpacing: 1, color: '#111' },
  eyebrow: { color: '#16A34A', fontWeight: '700' as const },
  title: { fontSize: 32, fontWeight: '700' as const, color: '#111', letterSpacing: -0.5 },
  section: { fontSize: 22, fontWeight: '700' as const, color: '#111' },
  body: { fontSize: 16, lineHeight: 22, color: '#525252' },
  pay: { fontSize: 16, lineHeight: 22, color: '#111' },
  card: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 16, padding: 16, gap: 4 },
  cardTitle: { fontSize: 18, fontWeight: '700' as const, color: '#111' },
  muted: { color: '#525252' },
  error: { color: '#DC2626' },
  primary: { backgroundColor: '#111', borderRadius: 999, minHeight: 52, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 16 },
  primaryText: { color: '#fff', fontWeight: '700' as const, textAlign: 'center' as const },
  quietButton: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 999, minHeight: 52, paddingHorizontal: 18, alignItems: 'center' as const, justifyContent: 'center' as const },
  timer: { fontSize: 18, fontWeight: '700' as const },
  mapPanel: { backgroundColor: '#f3f4f6', borderRadius: 16, minHeight: 140, padding: 16, justifyContent: 'flex-end' as const },
  quietText: { textAlign: 'center' as const, color: '#111', paddingVertical: 8 },
};
