import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

type Homeowner = {
  id: string;
  fullName: string;
  email: string;
  role: string;
  verified: boolean;
  projects: number;
  lastActive: string;
  location: string | null;
  status: 'active' | 'pending' | 'suspended';
  signupSource?: string | null;
  signupListingName?: string | null;
};

type PaginatedResponse = {
  data: Homeowner[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  summary?: {
    total: number;
    active: number;
    pending: number;
    suspended: number;
  };
};

export const useHomeowners = (
  page: number = 1,
  limit: number = 20,
  filters?: { search?: string; status?: string }
) => {
  const queryParams = new URLSearchParams({
    page: page.toString(),
    limit: limit.toString(),
    role: 'homeowner',
    ...(filters?.search && { search: filters.search }),
    ...(filters?.status && filters.status !== 'all' && { status: filters.status }),
  });

  return useQuery({
    queryKey: ['homeowners', page, limit, filters],
    queryFn: () => api.get<PaginatedResponse>(`/users?${queryParams}`),
  });
};

export type BusinessSignal = {
  reason: string;
  kind: string;
  listingId: string | null;
  listingName: string | null;
  publicUrl: string | null;
  claimStatus: string | null;
  weak: boolean;
};

export type BusinessReviewRow = {
  id: string;
  fullName: string;
  email: string;
  createdAt: string;
  role: string;
  signupSource: string;
  projectCount: number;
  signals: BusinessSignal[];
};

export const useBusinessReview = () => {
  return useQuery({
    queryKey: ['business-review'],
    queryFn: () => api.get<BusinessReviewRow[]>('/users/business-review'),
  });
};

export const useHomeownerFollowUpList = () => {
  return useQuery({
    queryKey: ['homeowner-follow-up-list'],
    queryFn: () => api.get<Array<{ id: string; fullName: string; email: string; createdAt: string; projectCount: number }>>('/users/homeowner-follow-up-list'),
  });
};

export const useApplyBusinessReview = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; action: string; note?: string; force?: boolean }) =>
      api.post(`/users/${input.id}/business-review`, {
        action: input.action,
        note: input.note || undefined,
        force: input.force || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['homeowners'] });
      queryClient.invalidateQueries({ queryKey: ['business-review'] });
      queryClient.invalidateQueries({ queryKey: ['homeowner-follow-up-list'] });
    },
  });
};
