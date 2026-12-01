import { Linking, Platform } from 'react-native';

export type ClaimHandoffKind = 'professional' | 'artisan' | 'vendor';

export function contractorClaimUrl(kind: ClaimHandoffKind, token: string) {
  return `https://gc.buildmyhouse.app/claim-listing/${encodeURIComponent(token)}?kind=${kind}`;
}

export function goToContractorApp(url: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.location.assign(url);
    return;
  }
  return Linking.openURL(url);
}
