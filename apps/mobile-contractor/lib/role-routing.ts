import { needsContractorIntroOnboarding } from '@/lib/onboarding';

export function startRouteFor(user?: {
  role?: string | null;
  profileSetupCompleted?: boolean | null;
  managedParticipant?: boolean | null;
  artisanClaimAccess?: boolean | null;
} | null) {
  if (user?.role === 'vendor') return '/vendor/manage';
  if (needsContractorIntroOnboarding(user)) return '/contractor/onboarding';
  return '/contractor/gc-dashboard';
}
