import { useLocalSearchParams, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { API_BASE_URL } from '@/lib/api';
import { getAuthToken, storeAuthToken } from '@/lib/auth';
import { jobChatDeviceSecret, rememberJobChatDevice } from '@/lib/job-invite-device';
import { VerificationCodeStep } from '@buildmyhouse/shared-ui';
import {
  projectInviteSignInOptions,
  projectInviteSignInStatus,
  sendProjectInviteSignInCode,
  sendSignInVerification,
  signInVerificationOptions,
  signInVerificationStatus,
  verifyProjectInviteSignIn,
  verifySignIn,
} from '@/lib/chat-code';

export default function JobChatSignInScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const token = String(params.token || '');
  const router = useRouter();
  const once = useRef(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [needsAccept, setNeedsAccept] = useState(false);
  const [jobId, setJobId] = useState('');
  const [resent, setResent] = useState(false);
  const [needCode, setNeedCode] = useState(false);
  const [projectSignIn, setProjectSignIn] = useState(false);
  const [deviceSecret, setDeviceSecret] = useState('');

  useEffect(() => {
    if (!token || once.current) return;
    once.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const existing = await getAuthToken();
        const deviceSecret = await jobChatDeviceSecret(`signin.${token.slice(0, 12)}`);
        setDeviceSecret(deviceSecret);
        let response = await fetch(`${API_BASE_URL}/job-chats/sign-in/${token}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceSecret }),
        });
        let body = await response.json().catch(() => ({}));
        if (body?.needsVerification) {
          if (!cancelled) setNeedCode(true);
          return;
        }
        if (!response.ok) {
          response = await fetch(`${API_BASE_URL}/project-invites/sign-in/${token}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deviceSecret }),
          });
          body = await response.json().catch(() => ({}));
          if (body?.needsVerification) {
            if (!cancelled) {
              setProjectSignIn(true);
              setNeedCode(true);
            }
            return;
          }
        }
        if (!response.ok) {
          if (existing) {
            router.replace('/contractor/chat' as never);
            return;
          }
          throw new Error(body.message || 'This sign-in link is no longer valid');
        }
        if (cancelled) return;
        await storeAuthToken(body.token);
        if (body.jobChatId) await rememberJobChatDevice(body.jobChatId, deviceSecret);
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', body.jobChatId ? `/job-chats/${body.jobChatId}` : `/contractor/chat?projectId=${body.projectId}`);
        }
        if (body.needsAccept && body.jobChatId) {
          setJobId(body.jobChatId);
          setNeedsAccept(true);
          return;
        }
        router.replace((body.jobChatId ? `/job-chats/${body.jobChatId}` : `/contractor/chat?projectId=${body.projectId}`) as never);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'This sign-in link is no longer valid');
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, router]);

  if (needsAccept && jobId) {
    return (
      <View style={{ flex: 1, backgroundColor: '#0A1628', padding: 24, gap: 12 }}>
        <Head>
          <meta name="referrer" content="no-referrer" />
        </Head>
        <Text style={{ fontSize: 28, fontWeight: '700', color: '#fff' }}>Accept this job</Text>
        <Text style={{ fontSize: 16, lineHeight: 22, color: '#CBD5E1' }}>Open the chat to accept or decline.</Text>
        <Pressable
          style={{ backgroundColor: '#C6F432', borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' }}
          onPress={() => router.replace(`/job-chats/${jobId}` as never)}
        >
          <Text style={{ color: '#0A1628', fontWeight: '700' }}>Open job chat</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#0A1628', padding: 24, gap: 12 }}>
      <Head>
        <meta name="referrer" content="no-referrer" />
      </Head>
      {needCode ? (
        <VerificationCodeStep
          tone="dark"
          submitLabel="Open chat"
          loadOptions={() => (projectSignIn ? projectInviteSignInOptions(token) : signInVerificationOptions(token, deviceSecret))}
          send={(channel, phone, enteredName) => (projectSignIn ? sendProjectInviteSignInCode(token, deviceSecret, channel, phone) : sendSignInVerification(token, deviceSecret, channel, phone, enteredName))}
          status={(challengeId) => (projectSignIn ? projectInviteSignInStatus(token, deviceSecret, challengeId) : signInVerificationStatus(token, deviceSecret, challengeId))}
          verify={(challengeId, code) => (projectSignIn ? verifyProjectInviteSignIn(token, deviceSecret, challengeId, code) : verifySignIn(token, deviceSecret, challengeId, code))}
          onVerified={async (result: any) => {
            await storeAuthToken(result.token);
            if (result.jobChatId) await rememberJobChatDevice(result.jobChatId, deviceSecret);
            router.replace((result.jobChatId ? `/job-chats/${result.jobChatId}` : `/contractor/chat?projectId=${result.projectId}`) as never);
          }}
        />
      ) : busy ? (
        <>
          <ActivityIndicator style={{ marginTop: 80 }} color="#C6F432" />
          <Text style={{ fontSize: 16, color: '#CBD5E1' }}>Opening your chat</Text>
        </>
      ) : (
        <>
          <Text style={{ fontSize: 28, fontWeight: '700', color: '#fff' }}>This sign-in link is no longer valid</Text>
          <Text style={{ fontSize: 16, lineHeight: 22, color: '#CBD5E1' }}>{resent ? 'Check your email. Tap Open my chat.' : (error && error !== 'This sign-in link is no longer valid' ? error : 'Ask for a new email, then tap Open my chat.')}</Text>
          <Pressable
            style={{ backgroundColor: '#C6F432', borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' }}
            onPress={() => {
              void fetch(`${API_BASE_URL}/job-chats/sign-in/${token}/again`, { method: 'POST' })
                .then(async (response) => {
                  if (response.ok) return response;
                  return fetch(`${API_BASE_URL}/project-invites/sign-in/${token}/again`, { method: 'POST' });
                })
                .then(async (response) => {
                  const body = await response.json().catch(() => ({}));
                  if (!response.ok) throw new Error(body.message || 'The sign-in email was not sent. Try again.');
                  setResent(true);
                })
                .catch((err) => setError(err instanceof Error ? err.message : 'The sign-in email was not sent. Try again.'));
            }}
          >
            <Text style={{ color: '#0A1628', fontWeight: '700' }}>Email a new sign-in link</Text>
          </Pressable>
          <Pressable
            style={{ borderWidth: 1, borderColor: '#1E3A5F', borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' }}
            onPress={() => router.replace('/contractor/chat' as never)}
          >
            <Text style={{ color: '#fff', fontWeight: '700' }}>Open Messages</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
