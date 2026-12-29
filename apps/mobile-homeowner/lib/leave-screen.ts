import { Platform } from 'react-native';

export function leaveScreen(
  router: { canGoBack: () => boolean; back: () => void; replace: (href: any) => void },
  fallback: string,
) {
  if (Platform.OS !== 'web' && router.canGoBack()) {
    router.back();
    return;
  }
  router.replace(fallback);
}
