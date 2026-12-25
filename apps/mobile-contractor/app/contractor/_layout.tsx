import { Redirect, Stack } from "expo-router";
import { useCurrentUser } from '@/hooks/useCurrentUser';

export default function ContractorLayout() {
  const { data: currentUser } = useCurrentUser();
  if (currentUser?.role === 'vendor') {
    return <Redirect href={"/vendor/manage" as any} />;
  }
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="verification" />
      <Stack.Screen name="gc-dashboard" />
      <Stack.Screen name="listings/index" />
      <Stack.Screen name="listings/[id]" />
      <Stack.Screen name="professional-listing" />
      <Stack.Screen name="gc-plans" />
      <Stack.Screen name="gc-profile" />
      <Stack.Screen name="gc-notifications" />
      <Stack.Screen name="gc-requests" />
      <Stack.Screen name="gc-request-detail" />
      <Stack.Screen name="gc-project-detail" />
      <Stack.Screen name="stage-detail" />
      <Stack.Screen name="chat" />
      <Stack.Screen name="talk-to-buildmyhouse" />
      <Stack.Screen name="privacy-settings" />
      <Stack.Screen name="terms-conditions" />
      <Stack.Screen name="help-support" />
      <Stack.Screen name="about" />
      <Stack.Screen name="install-app" />
    </Stack>
  );
}
