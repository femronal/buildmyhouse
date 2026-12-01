import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL, api } from '@/lib/api';
import { clearAuthToken, getAuthToken } from '@/lib/auth';
import { claimEndpoints, parseClaimKind } from '@/lib/claim-kind';

const HEADING = {
  professional: 'Claim your professional listing',
  artisan: 'Claim your artisan listing',
  vendor: 'Claim your shop listing',
} as const;

export default function ClaimListingScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ token?: string | string[]; kind?: string | string[] }>();
  const token = useMemo(() => (Array.isArray(params.token) ? params.token[0] : params.token) || '', [params.token]);
  const kind = useMemo(() => parseClaimKind(Array.isArray(params.kind) ? params.kind[0] : params.kind), [params.kind]);
  const [preview, setPreview] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const name = preview?.displayName || preview?.tradingName || '';

  useEffect(() => {
    if (!token || token === 'request') return;
    const path = claimEndpoints(kind, token);
    void fetch(`${API_BASE_URL}${path}`)
      .then(async (response) => {
        if (!response.ok) throw new Error('This claim link is invalid, expired, or already used.');
        setPreview(await response.json());
      })
      .catch((err) => setError(err.message));
  }, [token, kind]);

  const claim = async () => {
    const auth = await getAuthToken();
    if (!auth) {
      router.push(`/email-login?claimToken=${encodeURIComponent(token)}&claimKind=${kind}&mode=signup` as any);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const before = queryClient.getQueryData<any>(['current-user']);
      await api.post(claimEndpoints(kind, token), {});
      const me = await api.get('/auth/me');
      queryClient.setQueryData(['current-user'], me);
      if (kind === 'vendor') {
        if (me?.role && me.role === before?.role) {
          router.replace('/vendor/manage' as any);
          return;
        }
        await clearAuthToken();
        queryClient.clear();
        router.replace('/email-login?mode=signin&next=/vendor/manage&notice=shop-linked' as any);
        return;
      }
      router.replace('/contractor/gc-dashboard?listingIntro=1' as any);
    } catch (err: any) {
      setError(err?.message || 'Unable to claim this listing.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#fff', padding: 24, justifyContent: 'center' }}>
      <Text style={{ fontFamily: 'Poppins_700Bold', fontSize: 32, color: '#171717' }}>{HEADING[kind]}</Text>
      <Text style={{ fontFamily: 'Poppins_400Regular', color: '#525252', marginTop: 8, lineHeight: 22 }}>
        Claiming connects the listing to your account. It does not verify the business or mark it as used by BuildMyHouse.
      </Text>
      {name ? (
        <View style={{ marginTop: 20, borderWidth: 1, borderColor: '#E5E5E5', borderRadius: 16, padding: 16 }}>
          <Text style={{ fontFamily: 'Poppins_700Bold', fontSize: 20 }}>{name}</Text>
        </View>
      ) : null}
      {error ? <Text style={{ color: '#B91C1C', marginTop: 12 }}>{error}</Text> : null}
      <Pressable onPress={claim} disabled={busy || !token || token === 'request'} style={{ marginTop: 20, backgroundColor: '#171717', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontFamily: 'Poppins_600SemiBold' }}>Claim this listing</Text>}
      </Pressable>
    </View>
  );
}
