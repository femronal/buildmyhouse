import { View, Text, ActivityIndicator, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { storeAuthToken } from '@/lib/auth';
import { fetchAccessPreview, reopenAccess, accessVerificationOptions, accessVerificationStatus, sendAccessVerification, verifyAccessAndEnter, type AccessPreview } from '@/lib/project-access';
import { jobChatDeviceSecret } from '@/lib/job-invite-device';
import { VerificationCodeStep } from '@buildmyhouse/shared-ui';

export default function ProjectAccessScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = useMemo(() => (Array.isArray(params.token) ? params.token[0] : params.token)?.trim() || '', [params.token]);
  const [preview, setPreview] = useState<AccessPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [deviceSecret, setDeviceSecret] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('This project link is missing or invalid.');
      return;
    }
    void (async () => {
      try {
        const secret = await jobChatDeviceSecret(`access.${token.slice(0, 12)}`);
        setDeviceSecret(secret);
        try {
          const opened = await reopenAccess(token, secret);
          await storeAuthToken(opened.token);
          await queryClient.invalidateQueries({ queryKey: ['currentUser'] });
          router.replace(opened.redirectPath as never);
          return;
        } catch {
          // New browser needs a code.
        }
        setReady(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load project link.');
      }
    })();
    fetchAccessPreview(token).then(setPreview).catch((e) => setError(e?.message || 'Could not load project link.'));
  }, [token]);

  if (error) {
    return (
      <View style={{ flex: 1, padding: 24, backgroundColor: '#0A1628' }}>
        <Text style={{ fontSize: 22, fontWeight: '700', color: '#fff' }}>Link unavailable</Text>
        <Text style={{ marginTop: 8, color: '#CBD5E1' }}>{error}</Text>
      </View>
    );
  }

  if (!preview || !deviceSecret || !ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0A1628' }}>
        <ActivityIndicator color="#C6F432" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#0A1628' }}>
      <Text style={{ fontSize: 28, fontWeight: '700', paddingHorizontal: 24, paddingTop: 40, color: '#fff' }}>{preview.project.name}</Text>
      <VerificationCodeStep
        tone="dark"
        name={preview.contactName}
        submitLabel="Open project"
        loadOptions={() => accessVerificationOptions(token, deviceSecret)}
        send={(channel, phone) => sendAccessVerification(token, deviceSecret, channel, phone)}
        status={(challengeId) => accessVerificationStatus(token, deviceSecret, challengeId)}
        verify={(challengeId, code) => {
          if (!acceptTerms) throw new Error('Please accept the BuildMyHouse tracking terms to continue.');
          return verifyAccessAndEnter(token, deviceSecret, challengeId, code, acceptTerms);
        }}
        extra={(
          <Pressable onPress={() => setAcceptTerms((value) => !value)} style={{ minHeight: 48, justifyContent: 'center' }}>
            <Text style={{ color: '#fff' }}>{acceptTerms ? '☑' : '☐'} I accept the BuildMyHouse tracking terms</Text>
          </Pressable>
        )}
        onVerified={async (result: any) => {
          await storeAuthToken(result.token);
          await queryClient.invalidateQueries({ queryKey: ['currentUser'] });
          router.replace(result.redirectPath as never);
        }}
      />
    </View>
  );
}
