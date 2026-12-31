import { useLocalSearchParams, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { API_BASE_URL } from '@/lib/api';
import { getAuthToken, storeAuthToken } from '@/lib/auth';
import { jobChatDeviceSecret, rememberJobChatDevice } from '@/lib/job-invite-device';
import { VerificationCodeStep } from '@buildmyhouse/shared-ui';
import { sendSignInVerification, signInVerificationOptions, signInVerificationStatus, verifySignIn } from '@/lib/chat-code';

export default function JobChatSignInScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const token = String(params.token || '');
  const router = useRouter();
  const once = useRef(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [resent, setResent] = useState(false);
  const [needCode, setNeedCode] = useState(false);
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
        const response = await fetch(`${API_BASE_URL}/job-chats/sign-in/${token}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceSecret }),
        });
        const body = await response.json().catch(() => ({}));
        if (body?.needsVerification) {
          if (!cancelled) setNeedCode(true);
          return;
        }
        if (!response.ok) {
          if (existing) {
            router.replace('/(tabs)/chats' as never);
            return;
          }
          throw new Error(body.message || 'This sign-in link is no longer valid');
        }
        if (cancelled) return;
        await storeAuthToken(body.token);
        if (body.jobChatId) await rememberJobChatDevice(body.jobChatId, deviceSecret);
        if (PlatformReplace()) {
          window.history.replaceState({}, '', `/job-chats/${body.jobChatId}`);
        }
        router.replace(`/job-chats/${body.jobChatId}` as never);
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

  return (
    <View style={{ flex: 1, backgroundColor: '#fff', padding: 24, gap: 12 }}>
      <Head>
        <meta name="referrer" content="no-referrer" />
      </Head>
      {needCode ? (
        <VerificationCodeStep
          submitLabel="Open chat"
          loadOptions={() => signInVerificationOptions(token, deviceSecret)}
          send={(channel, phone, enteredName) => sendSignInVerification(token, deviceSecret, channel, phone, enteredName)}
          status={(challengeId) => signInVerificationStatus(token, deviceSecret, challengeId)}
          verify={(challengeId, code) => verifySignIn(token, deviceSecret, challengeId, code)}
          onVerified={async (result: any) => {
            await storeAuthToken(result.token);
            if (result.jobChatId) await rememberJobChatDevice(result.jobChatId, deviceSecret);
            router.replace(`/job-chats/${result.jobChatId}` as never);
          }}
        />
      ) : busy ? (
        <>
          <ActivityIndicator style={{ marginTop: 80 }} color="#111" />
          <Text style={{ fontSize: 16, color: '#525252' }}>Opening your chat</Text>
        </>
      ) : (
        <>
          <Text style={{ fontSize: 28, fontWeight: '700', color: '#111' }}>This sign-in link is no longer valid</Text>
          <Text style={{ fontSize: 16, lineHeight: 22, color: '#525252' }}>{resent ? 'Check your email. Tap Open my chat.' : (error && error !== 'This sign-in link is no longer valid' ? error : 'Ask for a new email, then tap Open my chat.')}</Text>
          <Pressable
            style={{ backgroundColor: '#111', borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' }}
            onPress={() => {
              void fetch(`${API_BASE_URL}/job-chats/sign-in/${token}/again`, { method: 'POST' })
                .then(async (response) => {
                  const body = await response.json().catch(() => ({}));
                  if (!response.ok) throw new Error(body.message || 'The sign-in email was not sent. Try again.');
                  setResent(true);
                })
                .catch((err) => setError(err instanceof Error ? err.message : 'The sign-in email was not sent. Try again.'));
            }}
          >
            <Text style={{ color: '#fff', fontWeight: '700' }}>Email a new sign-in link</Text>
          </Pressable>
          <Pressable
            style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center' }}
            onPress={() => router.replace('/(tabs)/chats' as never)}
          >
            <Text style={{ color: '#111', fontWeight: '700' }}>Open Chats</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

function PlatformReplace() {
  return typeof window !== 'undefined' && typeof window.history?.replaceState === 'function';
}
