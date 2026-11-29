import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { assertUploadAllowed, classifyLocalFile } from '@/lib/upload-rules';

export type UnverifiedGC = {
  id: string;
  userId: string;
  name: string;
  verified?: boolean;
  specialty: string;
  specialtyCategory?: 'repairer' | 'upgrader' | 'renovator' | 'general_contractor' | null;
  specialtyTags?: string[];
  location?: string | null;
  email?: string;
  user?: { id: string; fullName: string; email: string; phone?: string | null };
  createdAt: string;
  documents: string[];
  hasUploadedAllVerificationDocuments: boolean;
  uploadedRequiredDocumentCount: number;
  requiredDocumentCount: number;
  missingRequiredDocuments: string[];
  verificationDocuments: Array<{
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
    receivedOn?: string | null;
    reviewedAt?: string | null;
    uploadedByAdmin?: { id: string; name?: string | null } | null;
    reviewedByAdmin?: { id: string; name?: string | null } | null;
    historyCount?: number;
  }>;
};

export function useUnverifiedGCs() {
  return useQuery({
    queryKey: ['admin-unverified-gcs'],
    queryFn: () => api.get<UnverifiedGC[]>('/contractors/admin/unverified-gcs'),
  });
}

export function useVerifyGC() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      userId,
      verified,
      force,
      specialtyCategory,
      specialtyTags,
    }: {
      userId: string;
      verified: boolean;
      force?: boolean;
      specialtyCategory?: 'repairer' | 'upgrader' | 'renovator' | 'general_contractor';
      specialtyTags?: string[];
    }) => {
      try {
        return await api.patch(`/contractors/admin/${userId}/verification`, {
          verified,
          force: !!force,
          specialtyCategory,
          specialtyTags,
        });
      } catch (error: any) {
        const message = String(error?.message || '');
        const endpointMissing =
          message.includes('Cannot PATCH') || message.includes('404');

        if (endpointMissing && verified) {
          try {
            // Legacy backend compatibility.
            return await api.post(`/contractors/admin/${userId}/verify`, {
              force: !!force,
            });
          } catch {
            // Continue to next fallback below.
          }
        }

        if (endpointMissing && !verified) {
          try {
            // Newer generic users endpoint fallback.
            return await api.patch(`/users/${userId}/verification`, { verified });
          } catch {
            // Continue to next fallback below.
          }
        }

        if (endpointMissing && !verified) {
          throw new Error(
            'Disapprove requires the latest backend version. Deploy backend updates and try again.',
          );
        }

        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-unverified-gcs'] });
      queryClient.invalidateQueries({ queryKey: ['admin-contractors'] });
      queryClient.invalidateQueries({ queryKey: ['gc-profile'] });
    },
  });
}

export function useReviewVerificationDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { userId: string; documentType: string; status: 'unchecked' | 'passed' | 'failed' }) =>
      api.patch(`/contractors/admin/${input.userId}/verification-documents/${input.documentType}/review`, {
        status: input.status,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-unverified-gcs'] });
    },
  });
}

export type VerificationHistoryRow = {
  id: string;
  fileUrl: string;
  name: string;
  uploaderKind: 'contractor' | 'admin';
  uploadSource?: string | null;
  uploadedByAdmin?: { id: string; name?: string | null } | null;
  reviewStatus?: string | null;
  reviewedAt?: string | null;
  reviewedByAdmin?: { id: string; name?: string | null } | null;
  endedAt?: string | null;
  endedReason?: string | null;
};

export function useAdminUploadVerificationDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      userId: string;
      documentType: string;
      file: File;
      uploadSource: string;
      uploadSourceNote?: string;
      receivedOn?: string;
    }) => {
      const kind = classifyLocalFile(input.file.name, input.file.type);
      if (kind === 'video') throw new Error('Upload a photo or a PDF/Word document.');
      assertUploadAllowed(input.file, '/upload/document');
      const formData = new FormData();
      formData.append('file', input.file);
      formData.append('uploadSource', input.uploadSource);
      if (input.uploadSourceNote) formData.append('uploadSourceNote', input.uploadSourceNote);
      if (input.receivedOn) formData.append('receivedOn', input.receivedOn);
      return api.postForm(`/contractors/admin/${input.userId}/verification-documents/${input.documentType}/upload`, formData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-unverified-gcs'] });
      queryClient.invalidateQueries({ queryKey: ['admin-contractors'] });
      queryClient.invalidateQueries({ queryKey: ['gc-profile'] });
      queryClient.invalidateQueries({ queryKey: ['admin-verification-history'] });
    },
  });
}

export function useVerificationDocumentHistory(userId: string, documentType: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin-verification-history', userId, documentType],
    queryFn: () => api.get<VerificationHistoryRow[]>(`/contractors/admin/${userId}/verification-documents/${documentType}/history`),
    enabled: enabled && !!userId && !!documentType,
  });
}
