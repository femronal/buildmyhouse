import { useLocalSearchParams, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text } from 'react-native';
import { API_BASE_URL } from '@/lib/api';
import { storeAuthToken } from '@/lib/auth';
import { jobChatDeviceSecret, rememberJobChatDevice } from '@/lib/job-invite-device';
import { VerificationCodeStep } from '@buildmyhouse/shared-ui';
import { projectInviteOptions, projectInviteStatus, reopenProjectInvite, sendProjectInviteCode, verifyProjectInvite } from '@/lib/chat-code';

export default function ProjectInviteScreen() {
  const params = useLocalSearchParams<{ token?: string }>();
  const token = String(params.token || '');
  const router = useRouter();
  const [preview, setPreview] = useState<{ name: string; role: string; projectName: string; city?: string } | null>(null);
  const [error, setError] = useState('');
  const [deviceSecret, setDeviceSecret] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!token) return;
    void (async () => {
      try {
        const secret = await jobChatDeviceSecret(`project.${token.slice(0, 12)}`);
        setDeviceSecret(secret);
        try {
          const opened = await reopenProjectInvite(token, secret);
          await storeAuthToken(opened.token);
          if (opened.jobChatId) await rememberJobChatDevice(opened.jobChatId, secret);
          router.replace((opened.jobChatId ? `/job-chats/${opened.jobChatId}` : `/contractor/chat?projectId=${opened.projectId}`) as never);
          return;
        } catch {
          // New browser needs a code.
        }
        setReady(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not open this invite.');
      }
    })();
    fetch(`${API_BASE_URL}/project-invites/${token}`)
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || 'This link has expired. Ask BuildMyHouse for a new link.');
        setPreview(body);
      })
      .catch((err) => setError(err.message));
  }, [token]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#0A1628' }} contentContainerStyle={{ paddingBottom: 40 }}>
      <Head>
        <meta name="referrer" content="no-referrer" />
      </Head>
      <Text style={{ fontSize: 12, color: '#C6F432', fontFamily: 'Poppins_700Bold', paddingHorizontal: 24, paddingTop: 48 }}>BUILDMYHOUSE</Text>
      <Text style={{ fontSize: 32, color: '#fff', marginTop: 12, paddingHorizontal: 24, fontFamily: 'Poppins_700Bold' }}>
        {preview ? preview.projectName : 'Opening your invite'}
      </Text>
      {preview ? (
        <Text style={{ color: '#CBD5E1', marginTop: 8, paddingHorizontal: 24, fontFamily: 'Poppins_400Regular' }}>
          You were added as {preview.role}{preview.city ? ` in ${preview.city}` : ''}. Open this link and enter the code we send you.
        </Text>
      ) : null}
      {error ? <Text style={{ color: '#FCA5A5', marginTop: 16, paddingHorizontal: 24 }}>{error}</Text> : null}
      {!preview && !error ? <ActivityIndicator color="#C6F432" style={{ marginTop: 24 }} /> : null}
      {preview && deviceSecret && ready ? (
        <VerificationCodeStep
          tone="dark"
          name={preview.name}
          submitLabel="Open chat"
          loadOptions={() => projectInviteOptions(token)}
          send={(channel, phone) => sendProjectInviteCode(token, deviceSecret, channel, phone)}
          status={(challengeId) => projectInviteStatus(token, deviceSecret, challengeId)}
          verify={(challengeId, code) => verifyProjectInvite(token, deviceSecret, challengeId, code)}
          onVerified={async (result: any) => {
            await storeAuthToken(result.token);
            if (result.jobChatId) await rememberJobChatDevice(result.jobChatId, deviceSecret);
            router.replace((result.jobChatId ? `/job-chats/${result.jobChatId}` : `/contractor/chat?projectId=${result.projectId}`) as never);
          }}
        />
      ) : null}
    </ScrollView>
  );
}
