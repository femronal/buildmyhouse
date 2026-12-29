import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Headset, User } from 'phosphor-react-native';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { api } from '@/lib/api';
import { getAuthToken } from '@/lib/auth';
import { getBackendAssetUrl } from '@/lib/image';
import { jobChatStatusLabel, withChatFrom } from '@/lib/home-chips';
import NotificationBell from '@/components/NotificationBell';
import LogoText from '@/components/LogoText';
import {
  getFloatingTabBarMetrics,
  getScreenHorizontalPadding,
  getTabContentBottomPadding,
} from '@/lib/responsive-layout';

type InboxItem = {
  id: string;
  type: string;
  title: string;
  subtitle: string;
  preview: string;
  latestAt: string | null;
  unread: number;
  href: string;
  status?: string | null;
  pinned?: boolean;
};

function timeLabel(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export default function ChatsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tabBarMetrics = useMemo(() => getFloatingTabBarMetrics(width, insets.bottom), [width, insets.bottom]);
  const horizontalPadding = useMemo(() => getScreenHorizontalPadding(width), [width]);
  const tabContentBottomPadding = useMemo(() => getTabContentBottomPadding(tabBarMetrics), [tabBarMetrics]);
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const [headerImageFailed, setHeaderImageFailed] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  const inbox = useQuery({
    queryKey: ['inbox'],
    queryFn: async () => {
      const token = await getAuthToken();
      if (!token) {
        setSignedOut(true);
        return { items: [] as InboxItem[], unread: 0 };
      }
      setSignedOut(false);
      return api.get('/inbox') as Promise<{ items: InboxItem[]; unread: number }>;
    },
    enabled: !userLoading,
    refetchInterval: currentUser ? 20000 : false,
    refetchOnWindowFocus: true,
  });

  useFocusEffect(
    useCallback(() => {
      void inbox.refetch();
    }, [inbox.refetch]),
  );

  const items = inbox.data?.items || [];
  const projectTalk = items.filter((item) => item.type === 'talk');
  const pinned = items
    .filter((item) => item.pinned || item.type === 'general_talk')
    .map((item) => {
      const related = [item, ...projectTalk];
      const latest = [...related].sort((left, right) => {
        const leftAt = left.latestAt ? new Date(left.latestAt).getTime() : 0;
        const rightAt = right.latestAt ? new Date(right.latestAt).getTime() : 0;
        return rightAt - leftAt;
      })[0];
      return {
        ...item,
        unread: related.reduce((sum, row) => sum + row.unread, 0),
        preview: item.preview,
        latestAt: latest?.latestAt || item.latestAt,
      };
    });
  const rest = items.filter((item) => item.type !== 'talk' && !(item.pinned || item.type === 'general_talk'));
  const onlyTalk = rest.length === 0;

  return (
    <View className="flex-1" style={{ backgroundColor: '#050505' }}>
      <View
        className="pb-2 flex-row items-center gap-2"
        style={{ paddingTop: Math.max(12, insets.top + 8), paddingHorizontal: horizontalPadding }}
      >
        <TouchableOpacity
          onPress={() => router.push('/profile')}
          className="w-10 h-10 bg-white/10 border border-white/15 rounded-full items-center justify-center overflow-hidden"
        >
          {currentUser?.pictureUrl && !headerImageFailed ? (
            <Image
              source={{ uri: getBackendAssetUrl(currentUser.pictureUrl) }}
              className="w-full h-full"
              resizeMode="cover"
              onError={() => setHeaderImageFailed(true)}
            />
          ) : (
            <User size={22} color="#FFFFFF" weight="bold" />
          )}
        </TouchableOpacity>
        <View className="flex-1 items-center justify-center">
          <LogoText variant="white" size="lg" />
        </View>
        <NotificationBell dark />
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: horizontalPadding,
          paddingBottom: tabContentBottomPadding,
          paddingTop: 8,
        }}
      >
        <View className="w-full max-w-2xl self-center">
          <Text style={{ color: '#fff', fontFamily: 'Poppins_700Bold', fontSize: 32, marginBottom: 16 }}>Chats</Text>

          {userLoading || inbox.isLoading ? (
            <ActivityIndicator color="#fff" />
          ) : signedOut || !currentUser ? (
            <View style={{ gap: 12 }}>
              <Text style={{ color: 'rgba(255,255,255,0.6)', fontFamily: 'Poppins_400Regular' }}>
                Sign in to see your chats.
              </Text>
              <Pressable onPress={() => router.push('/login')} style={{ backgroundColor: '#C6F432', borderRadius: 999, paddingVertical: 12, alignItems: 'center' }}>
                <Text style={{ color: '#111', fontFamily: 'Poppins_700Bold' }}>Sign in</Text>
              </Pressable>
            </View>
          ) : inbox.isError ? (
            <View style={{ gap: 12 }}>
              <Text style={{ color: 'rgba(255,255,255,0.6)', fontFamily: 'Poppins_400Regular' }}>Chats could not load.</Text>
              <Pressable onPress={() => { void inbox.refetch(); }}>
                <Text style={{ color: '#C6F432', fontFamily: 'Poppins_600SemiBold' }}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {pinned.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => router.push(withChatFrom(item.href, 'chats') as never)}
                  style={{ backgroundColor: '#151515', borderRadius: 18, padding: 14, marginBottom: 10, flexDirection: 'row', gap: 12 }}
                >
                  <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#1f1f1f', alignItems: 'center', justifyContent: 'center' }}>
                    <Headset size={20} color="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ color: '#fff', fontFamily: 'Poppins_700Bold' }}>{item.title}</Text>
                      <Text style={{ color: '#C6F432', fontFamily: 'Poppins_500Medium', fontSize: 12 }}>{timeLabel(item.latestAt)}</Text>
                    </View>
                    <Text style={{ color: 'rgba(255,255,255,0.45)', fontFamily: 'Poppins_400Regular', fontSize: 12 }}>Pinned · Help and questions</Text>
                    <Text style={{ color: 'rgba(255,255,255,0.7)', fontFamily: 'Poppins_400Regular', marginTop: 4 }} numberOfLines={2}>
                      {item.preview || 'How can we help you?'}
                    </Text>
                  </View>
                  {item.unread > 0 ? (
                    <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: '#C6F432', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
                      <Text style={{ color: '#111', fontFamily: 'Poppins_700Bold', fontSize: 12 }}>{item.unread > 99 ? '99+' : item.unread}</Text>
                    </View>
                  ) : null}
                </Pressable>
              ))}

              {onlyTalk ? (
                <Text style={{ color: 'rgba(255,255,255,0.5)', fontFamily: 'Poppins_400Regular', marginBottom: 16 }}>
                  Start a job from Home when something needs doing at the property. Your job chats will show here.
                </Text>
              ) : null}

              {rest.map((item) => (
                <Pressable
                  key={`${item.type}-${item.id}`}
                  onPress={() => router.push(withChatFrom(item.href, 'chats') as never)}
                  style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.06)', flexDirection: 'row', gap: 12 }}
                >
                  <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#1f1f1f', alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: '#fff', fontFamily: 'Poppins_700Bold' }}>{(item.title || 'C').slice(0, 2).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <Text style={{ color: '#fff', fontFamily: 'Poppins_700Bold', flex: 1 }} numberOfLines={1}>{item.title}</Text>
                      <Text style={{ color: '#C6F432', fontFamily: 'Poppins_500Medium', fontSize: 12 }}>{timeLabel(item.latestAt)}</Text>
                    </View>
                    <Text style={{ color: 'rgba(255,255,255,0.45)', fontFamily: 'Poppins_400Regular', fontSize: 12 }}>
                      {item.type === 'job'
                        ? [item.subtitle && item.subtitle !== 'Job chat' ? item.subtitle : 'Job chat', jobChatStatusLabel(item.status)].join(' · ')
                        : item.subtitle}
                    </Text>
                    <Text style={{ color: 'rgba(255,255,255,0.7)', fontFamily: 'Poppins_400Regular', marginTop: 4 }} numberOfLines={2}>{item.preview}</Text>
                  </View>
                  {item.unread > 0 ? (
                    <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: '#C6F432', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, alignSelf: 'center' }}>
                      <Text style={{ color: '#111', fontFamily: 'Poppins_700Bold', fontSize: 12 }}>{item.unread > 99 ? '99+' : item.unread}</Text>
                    </View>
                  ) : null}
                </Pressable>
              ))}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
