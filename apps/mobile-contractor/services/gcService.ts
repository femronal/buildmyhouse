import { api } from '@/lib/api';
import type { HomePayload } from '@/lib/gc-home';

export interface PendingRequest {
  id: string;
  projectId: string;
  status: string;
  sentAt: string;
  project: {
    id: string;
    name: string;
    address: string;
    budget: number;
    planPdfUrl?: string;
    planFileName?: string;
    aiAnalysis?: any;
    homeownerFiles?: {
      photoUrls?: string[];
      photos?: Array<{ url: string; name?: string }>;
      totalPhotos?: number;
      pdfUrl?: string | null;
      pdfFileName?: string | null;
      hasPdf?: boolean;
    };
    homeowner: {
      id: string;
      fullName: string;
      email: string;
      phone?: string;
    };
  };
}

export interface AcceptRequestData {
  estimatedBudget?: number;
  estimatedDuration?: string;
  gcNotes?: string;
}

export const gcService = {
  getPendingRequests: async (): Promise<PendingRequest[]> => {
    try {
      const response = await api.get('/contractors/requests/pending');
      const result = response.data || response || [];
      return result;
    } catch (error) {
      console.error('❌ [gcService] Error fetching pending requests:', error);
      return [];
    }
  },

  agreeQuote: async (requestId: string, data: AcceptRequestData) => {
    return api.post(`/contractors/requests/${requestId}/agree-quote`, data);
  },

  acceptRequest: async (requestId: string, data: AcceptRequestData) => {
    try {
      const endpoint = `/contractors/requests/${requestId}/accept`;
      const response = await api.post(endpoint, data);
      // Backend returns the data directly (NestJS wraps it)
      return response;
    } catch (error: any) {
      console.error('❌ [gcService] Accept error:', error);
      if (error?.response) {
        console.error('❌ [gcService] Error response:', error.response);
      }
      throw error;
    }
  },

  rejectRequest: async (requestId: string, reason?: string) => {
    return api.post(`/contractors/requests/${requestId}/reject`, { reason });
  },

  getEarnings: async (): Promise<GCEarningsProject[]> => {
    const response = await api.get('/contractors/earnings');
    return Array.isArray(response) ? response : [];
  },

  getHomeNextSteps: async (): Promise<HomePayload> => {
    const response = await api.get('/contractor/home-next-steps');
    return {
      jobs: Array.isArray(response?.jobs) ? response.jobs : [],
      finished: Array.isArray(response?.finished) ? response.finished : [],
    };
  },
};

export interface GCEarningsProject {
  id: string;
  name: string;
  status: string;
  budget: number;
  earned: number;
  pending: number;
  paidToYou?: number;
  leftOnThisJob?: number;
  fullJobPrice?: number;
  paidToShops?: number;
  paidToTeamMembers?: number;
  paymentModel?: 'pay_in_full' | 'pay_by_stage' | null;
  profit?: number;
  progress: number;
  currentStage?: string;
  dueDate?: string;
  startDate?: string;
  clientName: string;
  materialsTotal: number;
  teamTotal: number;
  recordedCosts: number;
  stageBreakdown: Array<{ name: string; estimatedCost?: number; status: string }>;
  payments: Array<{ id: string; amount: number; method: string; stageId: string | null; createdAt: string }>;
}



