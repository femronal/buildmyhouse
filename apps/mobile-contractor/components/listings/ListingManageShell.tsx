import { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { clearAuthToken } from '@/lib/auth';

export default function ListingManageShell({
  title,
  backHref,
  children,
}: {
  title?: string;
  backHref?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#fff' }} contentContainerStyle={{ padding: 20, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
          {backHref ? (
            <Pressable onPress={() => router.push(backHref as any)}>
              <Text style={{ fontFamily: 'Poppins_600SemiBold' }}>Back</Text>
            </Pressable>
          ) : null}
          {title ? <Text style={{ fontFamily: 'Poppins_700Bold', fontSize: 24, flex: 1 }}>{title}</Text> : null}
        </View>
        <Pressable
          onPress={async () => {
            await clearAuthToken();
            router.replace('/login' as any);
          }}
        >
          <Text style={{ fontFamily: 'Poppins_600SemiBold' }}>Sign out</Text>
        </Pressable>
      </View>
      {children}
    </ScrollView>
  );
}
