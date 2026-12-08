import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { clearAuthToken, getAuthToken } from '@/lib/auth';

export interface User {
  id: string;
  email: string;
  fullName: string;
  pictureUrl?: string | null;
  phone?: string;
  role: string;
  verified: boolean;
  profileSetupCompleted?: boolean;
  hasVendorProfile?: boolean;
  hasClaimedListing?: boolean;
  artisanClaimAccess?: boolean;
  listingManagementIntroSeenAt?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  homeownerTermsAcceptedAt?: string | null;
  gcTermsAcceptedAt?: string | null;
}

export function useCurrentUser() {
  return useQuery({
    queryKey: ['current-user'],
    queryFn: async () => {
      const token = await getAuthToken();
      if (!token) return null;
      try {
        return await api.get('/auth/me');
      } catch (error: any) {
        if (error?.status === 401) {
          await clearAuthToken();
          return null;
        }
        throw error;
      }
    },
    retry: 1,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });
}


