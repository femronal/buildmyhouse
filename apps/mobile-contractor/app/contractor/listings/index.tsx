import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { api } from '@/lib/api';
import { InviteClientSheet } from '@/components/InviteClientSheet';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { fetchManagedProfessionalProfile } from '@/lib/professional-manage';
import { buildListingCards } from '@/lib/my-listings';

export default function MyListingsScreen() {
  const router = useRouter();
  const { data: currentUser } = useCurrentUser();
  const [cards, setCards] = useState<ReturnType<typeof buildListingCards>['cards']>([]);
  const [error, setError] = useState('');
  const [showInvite, setShowInvite] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [artisansResult, professionalResult] = await Promise.allSettled([
        api.get('/artisans/my-listings'),
        fetchManagedProfessionalProfile(),
      ]);
      if (cancelled) return;
      const artisanError = artisansResult.status === 'rejected' ? artisansResult.reason?.message || 'Unable to load artisan listings.' : '';
      const professionalMessage = professionalResult.status === 'rejected'
        ? String(professionalResult.reason?.message || 'Unable to load the professional listing.')
        : '';
      const professional = professionalResult.status === 'fulfilled'
        ? professionalResult.value
        : { error: professionalMessage };
      const professionalIsNone = /does not manage/i.test(professionalMessage);
      if (artisanError) setError(artisanError);
      else if (professionalResult.status === 'rejected' && !professionalIsNone) setError(professionalMessage);
      else setError('');
      setCards(buildListingCards({
        professional,
        artisans: artisansResult.status === 'fulfilled' ? artisansResult.value : [],
        vendor: currentUser?.hasVendorProfile === true,
      }).cards);
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.hasVendorProfile]);

  return (
    <View style={{ flex: 1, backgroundColor: '#fff', padding: 20 }}>
      <Text style={{ fontFamily: 'Poppins_700Bold', fontSize: 28 }}>My listings</Text>
      <Text style={{ fontFamily: 'Poppins_400Regular', color: '#525252', marginTop: 6, marginBottom: 16 }}>
        Listings claimed by this account. A trust score is profile information, not verification.
      </Text>
      <Pressable onPress={() => setShowInvite(true)} style={{ borderWidth: 1, borderColor: '#111', borderRadius: 12, padding: 12, marginBottom: 16 }}>
        <Text style={{ fontFamily: 'Poppins_600SemiBold' }}>Invite your client</Text>
      </Pressable>
      <InviteClientSheet visible={showInvite} onClose={() => setShowInvite(false)} />
      {error ? <Text style={{ color: '#B91C1C' }}>{error}</Text> : null}
      {cards.map((card) => (
        <Pressable key={card.id} onPress={() => router.push(card.href as any)} style={{ borderWidth: 1, borderColor: '#E5E5E5', borderRadius: 16, padding: 14, marginBottom: 12 }}>
          <Text style={{ fontFamily: 'Poppins_700Bold', fontSize: 18 }}>{card.title}</Text>
          <Text style={{ fontFamily: 'Poppins_400Regular', marginTop: 4 }}>{card.kindLabel}</Text>
          {card.detail ? <Text style={{ fontFamily: 'Poppins_400Regular', marginTop: 4 }}>{card.detail}</Text> : null}
          <Text style={{ fontFamily: 'Poppins_600SemiBold', marginTop: 8 }}>Manage →</Text>
        </Pressable>
      ))}
      {!error && cards.length === 0 ? <Text style={{ fontFamily: 'Poppins_400Regular' }}>No claimed listings yet.</Text> : null}
    </View>
  );
}
