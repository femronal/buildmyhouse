import { Tabs } from "expo-router";
import { House, ChatCircle, Wallet } from "phosphor-react-native";
import { View, Platform, useWindowDimensions } from "react-native";
import { useMemo } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { getFloatingTabBarMetrics } from "@/lib/responsive-layout";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { api } from "@/lib/api";

export default function TabsLayout() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const metrics = useMemo(
    () => getFloatingTabBarMetrics(width, insets.bottom),
    [width, insets.bottom],
  );
  const isCompact = width <= 390;
  const isDesktopTab = width >= 768;
  const { data: currentUser } = useCurrentUser();
  const inbox = useQuery({
    queryKey: ['inbox'],
    queryFn: () => api.get('/inbox') as Promise<{ unread: number }>,
    enabled: Boolean(currentUser),
    refetchInterval: currentUser ? 20000 : false,
  });
  const unread = inbox.data?.unread || 0;
  const badge = unread > 99 ? '99+' : unread > 0 ? String(unread) : undefined;

  const renderIcon = (Icon: any) =>
    function TabIcon({ color, focused }: { color: string; focused: boolean }) {
      return (
        <View
          className="items-center justify-center"
          style={{
            width: isDesktopTab ? 32 : undefined,
            height: isDesktopTab ? 32 : undefined,
            paddingVertical: isDesktopTab ? 0 : 6,
            paddingHorizontal: isDesktopTab ? 0 : 8,
          }}
        >
          <Icon
            size={isCompact ? 22 : 24}
            color={focused ? '#C6F432' : color}
            weight={focused ? 'fill' : 'regular'}
          />
        </View>
      );
    };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarLabelPosition: isDesktopTab ? 'beside-icon' : 'below-icon',
        tabBarStyle: {
          position: 'absolute',
          bottom: metrics.bottomInset,
          left: metrics.sideInset,
          right: metrics.sideInset,
          height: metrics.height,
          backgroundColor: '#111111',
          borderRadius: metrics.borderRadius,
          borderTopWidth: 0,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.3,
          shadowRadius: 16,
          elevation: 10,
          paddingHorizontal: isCompact ? 6 : 10,
          ...(Platform.OS === 'web' && isDesktopTab
            ? ({
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-around',
              } as any)
            : null),
          ...(Platform.OS === 'web'
            ? ({
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.08)',
              } as any)
            : null),
        },
        tabBarActiveTintColor: '#C6F432',
        tabBarInactiveTintColor: '#9CA3AF',
        tabBarIconStyle: {
          marginBottom: isDesktopTab ? 0 : isCompact ? 6 : 8,
        },
        tabBarLabelStyle: {
          fontFamily: 'Poppins_600SemiBold',
          fontSize: isCompact ? 11 : 13,
          marginTop: 0,
          marginLeft: isDesktopTab ? 2 : 0,
          fontWeight: '600',
          lineHeight: isDesktopTab ? 20 : isCompact ? 14 : 16,
          ...(isDesktopTab ? { alignSelf: 'center' as const } : null),
        },
        tabBarItemStyle: {
          flexDirection: isDesktopTab ? 'row' : 'column',
          alignItems: 'center',
          justifyContent: 'center',
          paddingTop: isCompact ? 6 : 8,
          paddingBottom: isCompact ? 4 : 6,
          ...(isDesktopTab ? { gap: 6 } : null),
        },
        tabBarBadgeStyle: {
          backgroundColor: '#C6F432',
          color: '#111111',
          fontFamily: 'Poppins_700Bold',
          fontSize: 11,
        },
      }}
    >
      <Tabs.Screen name="home" options={{ title: "Home", tabBarIcon: renderIcon(House) }} />
      <Tabs.Screen
        name="chats"
        options={{
          title: "Chats",
          tabBarIcon: renderIcon(ChatCircle),
          tabBarBadge: badge,
        }}
      />
      <Tabs.Screen name="finance" options={{ title: "Finance", tabBarIcon: renderIcon(Wallet) }} />
      <Tabs.Screen name="property-projects-nigeria" options={{ href: null }} />
      <Tabs.Screen name="build-opportunities-nigeria" options={{ href: null }} />
    </Tabs>
  );
}
