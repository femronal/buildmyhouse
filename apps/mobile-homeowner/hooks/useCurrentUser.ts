import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { clearAuthToken, getAuthToken } from '@/lib/auth';

interface User {
  id: string;
  email: string;
  fullName: string;
  pictureUrl?: string | null;
  role: string;
  verified: boolean;
  profileSetupCompleted?: boolean;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  homeownerTermsAcceptedAt?: string | null;
  gcTermsAcceptedAt?: string | null;
  createdAt: string;
}

export function useCurrentUser() {
  return useQuery<User>({
    queryKey: ['currentUser'],
    queryFn: async () => {
      const token = await getAuthToken();
      if (!token) {
        throw new Error('Not authenticated');
      }
      try {
        return await api.get('/auth/me');
      } catch (error: any) {
        if (error?.status === 401) await clearAuthToken();
        throw error;
      }
    },
    retry: 1,
    staleTime: 5 * 60 * 1000,
  });
}




