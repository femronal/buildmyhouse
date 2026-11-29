import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface ContractorCertification {
  id: string;
  name: string;
  fileUrl: string;
  documentType?: string | null;
  expiryYear?: string | null;
  createdAt: string;
}

export interface GCProfile {
  id: string;
  contractorProfileId?: string | null;
  fullName: string;
  email: string;
  phone?: string | null;
  pictureUrl?: string | null;
  verified: boolean;
  profileSetupCompleted?: boolean;
  location?: string | null;
  stateLabel?: string | null;
  lgaLabel?: string | null;
  specialty: string;
  experienceYears?: number | null;
  experience?: string | null;
  rating: number;
  reviews?: number;
  reviewLink?: string | null;
  totalProjects: number;
  activeProjects: number;
  completedProjects: number;
  totalEarnings: number;
  certifications?: ContractorCertification[];
  specialtyCategory?: 'repairer' | 'upgrader' | 'renovator' | 'general_contractor' | null;
  specialtyTags?: string[];
  verificationRequiredDocuments?: Array<{
    type: string;
    title: string;
    description: string;
    uploaded: boolean;
    fileUrl?: string | null;
    expiryYear?: string | null;
    uploadedAt?: string | null;
    answer?: string | null;
    reviewStatus?: string | null;
    status?: string | null;
    uploaderKind?: 'contractor' | 'admin' | null;
    uploadSource?: string | null;
  }>;
  verificationUploadedDocuments?: ContractorCertification[];
  verificationUploadedCount?: number;
  verificationRequiredCount?: number;
  verificationMissingDocuments?: string[];
  hasUploadedAllVerificationDocuments?: boolean;
  professionalOnboardingCompleted?: boolean;
  professionalOnboardingSkipped?: boolean;
}

export function useGCProfile() {
  return useQuery<GCProfile>({
    queryKey: ['gc-profile'],
    queryFn: () => api.get('/contractors/profile'),
    staleTime: 60 * 1000,
  });
}

export function useUpdateGCProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: {
      experienceYears?: number;
      location?: string;
      stateLabel?: string;
      lgaLabel?: string;
      specialtyCategory?: 'repairer' | 'upgrader' | 'renovator' | 'general_contractor';
      specialtyTags?: string[];
      professionalOnboardingCompleted?: boolean;
      professionalOnboardingSkipped?: boolean;
    }) =>
      api.patch('/contractors/profile', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gc-profile'] });
    },
  });
}

export function useCreateCertification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { name: string; fileUrl: string; expiryYear?: string }) =>
      api.post('/contractors/certifications', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gc-profile'] });
    },
  });
}

export function useDeleteCertification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/contractors/certifications/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gc-profile'] });
    },
  });
}

export function useUpsertVerificationDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { documentType: string; fileUrl: string; expiryYear?: string }) =>
      api.post('/contractors/verification-documents', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gc-profile'] });
    },
  });
}
